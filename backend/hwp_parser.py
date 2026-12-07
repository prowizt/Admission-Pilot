# 한글 문서(.hwp / .hwpx) 글자·표 추출 — 챗봇 첨부(/parse-file)용
#  - 한컴오피스 없이 파이썬만으로 읽음 (2026-11-16). PDF 처럼 글자 + 표(마크다운)를 돌려줌.
#  - .hwpx: zip 안의 Contents/section*.xml 을 읽음 → 표의 칸·병합 정보까지 그대로 살림.
#  - .hwp (5.0 바이너리): olefile 로 BodyText/Section* 을 풀어 문단 글자와 표(행·열·병합) 정보를 읽음.
#  - 병합된 칸은 엑셀 첨부와 같이 왼쪽 위 값으로 채움 (빈칸이 '병합'인지 '없음'인지 헷갈리지 않게).
#  - 암호 문서·배포용 문서는 읽을 수 없어 ValueError 로 안내 문구를 돌려줌.
import io
import re
import struct
import zipfile
import zlib
import xml.etree.ElementTree as ET


# ---------------------------------------------------------------- 공통

def _grid_from_cells(cells, n_rows=0, n_cols=0):
    """cells: [(row, col, rowspan, colspan, text)] → 병합 칸을 채운 2차원 리스트"""
    if not cells:
        return []
    n_rows = max([n_rows] + [r + max(rs, 1) for r, c, rs, cs, t in cells])
    n_cols = max([n_cols] + [c + max(cs, 1) for r, c, rs, cs, t in cells])
    grid = [["" for _ in range(n_cols)] for _ in range(n_rows)]
    for r, c, rs, cs, t in cells:
        for rr in range(r, r + max(rs, 1)):
            for cc in range(c, c + max(cs, 1)):
                if rr < n_rows and cc < n_cols:
                    grid[rr][cc] = t
    return grid


def _clean(text):
    text = re.sub(r"[ \t ]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


# ---------------------------------------------------------------- .hwpx

def _local(tag):
    return tag.rsplit("}", 1)[-1]


def _hwpx_text_of(el):
    """문단(p) 안의 글자. 안에 든 표는 따로 처리하므로 건너뜀"""
    out = []
    for ch in el:
        name = _local(ch.tag)
        if name == "tbl":
            continue
        if name == "t":
            out.append(ch.text or "")
            for sub in ch:  # <hp:t> 안의 탭·줄바꿈 표시
                if _local(sub.tag) == "tab":
                    out.append("\t")
                elif _local(sub.tag) in ("lineBreak", "br"):
                    out.append("\n")
                out.append(sub.tail or "")
        else:
            out.append(_hwpx_text_of(ch))
    return "".join(out)


def _hwpx_table(tbl, to_md):
    cells = []
    for tc in tbl.iter():
        if _local(tc.tag) != "tc":
            continue
        r = c = 0
        rs = cs = 1
        texts = []
        for ch in tc:
            name = _local(ch.tag)
            if name == "cellAddr":
                c, r = int(ch.get("colAddr", 0)), int(ch.get("rowAddr", 0))
            elif name == "cellSpan":
                cs, rs = int(ch.get("colSpan", 1)), int(ch.get("rowSpan", 1))
            elif name == "subList":
                for p in ch.iter():
                    if _local(p.tag) == "p":
                        texts.append(_hwpx_text_of(p).strip())
        cells.append((r, c, rs, cs, " ".join(t for t in texts if t)))
    return to_md(_grid_from_cells(cells, int(tbl.get("rowCnt", 0)), int(tbl.get("colCnt", 0))))


def _hwpx_walk(el, to_md, out, in_table=False):
    for ch in el:
        name = _local(ch.tag)
        if name == "tbl":
            if not in_table:
                out.append(_hwpx_table(ch, to_md))
            continue
        if name == "p":
            line = _hwpx_text_of(ch)
            if line.strip():
                out.append(line + "\n")
            _hwpx_walk(ch, to_md, out, in_table)  # 문단 안에 든 표
            continue
        _hwpx_walk(ch, to_md, out, in_table)


def parse_hwpx(content: bytes, to_md) -> str:
    try:
        zf = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile:
        raise ValueError("한글(.hwpx) 파일을 열 수 없습니다. 파일이 손상됐거나 암호가 걸려 있을 수 있습니다.")
    names = sorted((n for n in zf.namelist() if re.match(r"Contents/section\d+\.xml$", n)),
                   key=lambda n: int(re.search(r"(\d+)", n.rsplit("/", 1)[-1]).group(1)))
    if not names:
        raise ValueError("한글(.hwpx) 파일에서 본문을 찾지 못했습니다.")
    out = []
    for n in names:
        root = ET.fromstring(zf.read(n))
        _hwpx_walk(root, to_md, out)
    return _clean("".join(out))


# ---------------------------------------------------------------- .hwp (5.0)

_TAG_PARA_TEXT = 67     # HWPTAG_BEGIN(16) + 51
_TAG_CTRL_HEADER = 71
_TAG_LIST_HEADER = 72
_TAG_TABLE = 77
# 8글자(16바이트)를 차지하는 조절 문자 (나머지 0~31 은 1글자)
_WIDE_CTRL = {1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23}


def _hwp_records(data):
    pos, n = 0, len(data)
    while pos + 4 <= n:
        h = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        tag, level, size = h & 0x3FF, (h >> 10) & 0x3FF, (h >> 20) & 0xFFF
        if size == 0xFFF:
            if pos + 4 > n:
                break
            size = struct.unpack_from("<I", data, pos)[0]
            pos += 4
        yield tag, level, data[pos:pos + size]
        pos += size


def _hwp_para_text(payload):
    out, i, n = [], 0, len(payload) // 2
    chars = struct.unpack_from(f"<{n}H", payload, 0)
    while i < n:
        c = chars[i]
        if c >= 32:
            out.append(chr(c))
            i += 1
        elif c in _WIDE_CTRL:
            if c == 9:
                out.append("\t")
            i += 8
        else:
            if c in (10, 13):
                out.append("\n")
            elif c in (24,):
                out.append("-")
            elif c in (30, 31):
                out.append(" ")
            i += 1
    return "".join(out)


class _HwpTable:
    def __init__(self, level):
        self.level = level  # 표 조절(CTRL_HEADER) 의 level — 칸 목록(LIST_HEADER)은 level+1
        self.rows = self.cols = 0
        self.cells = []     # [row, col, rowspan, colspan, [글자...]]

    def add_text(self, text):
        if self.cells:
            self.cells[-1][4].append(text)

    def to_md(self, to_md):
        cells = [(r, c, rs, cs, " ".join(t.strip() for t in ts if t.strip())) for r, c, rs, cs, ts in self.cells]
        return to_md(_grid_from_cells(cells, self.rows, self.cols))


def _hwp_section_text(data, to_md):
    out, stack = [], []  # stack: 열려 있는 표 (표 안의 표 포함)

    def emit(text):
        if stack:
            stack[-1].add_text(text)
        else:
            out.append(text)

    for tag, level, payload in _hwp_records(data):
        # 이 기록이 표보다 바깥 단계면 표가 끝난 것 → 마크다운으로 내보냄
        while stack and level <= stack[-1].level:
            t = stack.pop()
            md = t.to_md(to_md)
            if stack:
                stack[-1].add_text(" / ".join(" ".join(r) for r in _grid_from_cells(
                    [(r, c, rs, cs, " ".join(ts)) for r, c, rs, cs, ts in t.cells])))
            else:
                out.append(md)
        if tag == _TAG_PARA_TEXT:
            text = _hwp_para_text(payload)
            if text.strip():
                emit(text if text.endswith("\n") else text + "\n")
        elif tag == _TAG_CTRL_HEADER and payload[:4] == b" lbt":  # 'tbl ' (거꾸로 저장됨)
            stack.append(_HwpTable(level))
        elif stack and tag == _TAG_TABLE and level == stack[-1].level + 1 and len(payload) >= 8:
            stack[-1].rows, stack[-1].cols = struct.unpack_from("<HH", payload, 4)
        elif stack and tag == _TAG_LIST_HEADER and level == stack[-1].level + 1 and len(payload) >= 16:
            c, r, cs, rs = struct.unpack_from("<HHHH", payload, 8)
            stack[-1].cells.append([r, c, rs, cs, []])
    while stack:
        t = stack.pop()
        out.append(t.to_md(to_md))
    return "".join(out)


def parse_hwp(content: bytes, to_md) -> str:
    import olefile
    try:
        ole = olefile.OleFileIO(io.BytesIO(content))
    except Exception:
        raise ValueError("한글(.hwp) 파일을 열 수 없습니다. 아주 옛날 형식(한글 97 이전)이거나 손상된 파일일 수 있습니다.")
    try:
        header = ole.openstream("FileHeader").read()
        flags = struct.unpack_from("<I", header, 36)[0]
        if flags & 0x02:
            raise ValueError("암호가 걸린 한글 문서라 읽을 수 없습니다. 암호를 풀어 다시 저장하거나 PDF 로 저장해 첨부해 주세요.")
        if flags & 0x04:
            raise ValueError("배포용(복사 방지) 한글 문서라 읽을 수 없습니다. PDF 로 저장해 첨부해 주세요.")
        compressed = bool(flags & 0x01)
        sections = sorted((e for e in ole.listdir() if len(e) == 2 and e[0] == "BodyText" and e[1].startswith("Section")),
                          key=lambda e: int(e[1][7:] or 0))
        out = []
        for e in sections:
            data = ole.openstream(e).read()
            if compressed:
                data = zlib.decompress(data, -15)
            out.append(_hwp_section_text(data, to_md))
        return _clean("".join(out))
    finally:
        ole.close()


def parse_hangul(filename: str, content: bytes, to_md) -> str:
    """파일 이름 확장자에 맞춰 .hwp / .hwpx 를 읽어 글자+표(마크다운) 문자열을 돌려줌"""
    if filename.lower().endswith(".hwpx"):
        return parse_hwpx(content, to_md)
    # .hwp 인데 실제 내용이 hwpx(zip)인 경우도 있음
    if content[:2] == b"PK":
        return parse_hwpx(content, to_md)
    return parse_hwp(content, to_md)
