// ==========================================
// [웹 호스팅 대응] 크롬 확장 API가 없는 일반 웹 브라우저(iframe) 환경 지원을 위한 Mocking 로직
// ==========================================
if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
  window.chrome = {
    storage: {
      local: {
        get: (keys, callback) => {
          const result = {};
          keys.forEach(key => {
            const val = localStorage.getItem(key);
            try {
              result[key] = val ? JSON.parse(val) : null;
            } catch (e) {
              result[key] = val;
            }
          });
          callback(result);
        },
        set: (items, callback) => {
          Object.entries(items).forEach(([key, val]) => {
            localStorage.setItem(key, JSON.stringify(val));
          });
          if (callback) callback();
        }
      }
    },
    tabs: {
      query: (queryInfo, callback) => {
        // 일반 웹페이지 환경에서는 브라우저 탭 텍스트 스크랩을 수행할 수 없으므로 빈 결과를 반환합니다.
        callback([]);
      }
    }
  };
}

const chatContainer = document.getElementById('chat-container');
let BASE_URL = 'https://ipw.daedong.ac.kr:8443/api';
const devModeCheckbox = document.getElementById('dev-mode-checkbox');

// 앱 시작 시 개발자 모드 설정 불러오기
chrome.storage.local.get(['isDevMode'], (result) => {
  if (result.isDevMode) {
    devModeCheckbox.checked = true;
    BASE_URL = 'http://127.0.0.1:8000';
  } else {
    devModeCheckbox.checked = false;
    BASE_URL = 'https://ipw.daedong.ac.kr:8443/api';
  }
  checkServerStatus(); // 설정 로드 후 상태 즉시 확인
});

devModeCheckbox.addEventListener('change', (e) => {
  const isDev = e.target.checked;
  chrome.storage.local.set({ isDevMode: isDev });
  BASE_URL = isDev ? 'http://127.0.0.1:8000' : 'https://ipw.daedong.ac.kr:8443/api';
  checkServerStatus(); // 토글 즉시 상태 확인
});

const chatBox = document.getElementById('chat-box');
const chatInput = document.getElementById('chat-input');
const btnSend = document.getElementById('btn-send');
const btnStop = document.getElementById('btn-stop');
let currentAbortController = null;
const btnScrap = document.getElementById('btn-scrap');
const scrapStatus = document.getElementById('scrap-status');
const btnClearChat = document.getElementById('btn-clear-chat'); // 대화 비우기 버튼

const btnUpload = document.getElementById('btn-upload');
const fileUploadInput = document.getElementById('file-upload-input');
const uploadStatusContainer = document.getElementById('upload-status-container');
const uploadWarningMsg = document.getElementById('upload-warning-msg');
// 설정 DOM 요소
const btnToggleSettings = document.getElementById('btn-toggle-settings');
const settingsBody = document.getElementById('settings-body');
const settingsArrow = document.getElementById('settings-arrow');

const savedModelsSelect = document.getElementById('saved-models-select');
const btnEditModel = document.getElementById('btn-edit-model');
const btnDeleteModel = document.getElementById('btn-delete-model');
const btnCancelEdit = document.getElementById('btn-cancel-edit');
const editModelId = document.getElementById('edit-model-id');
const formTitle = document.getElementById('form-title');

const newModelAlias = document.getElementById('new-model-alias');
const newRouterModelId = document.getElementById('new-router-model-id');
const newModelId = document.getElementById('new-model-id');
const newModelApiKey = document.getElementById('new-model-apikey');
const btnAddModel = document.getElementById('btn-add-model');

let scrapedWebContext = "";
// [NEW] 다중 첨부 파일 관리 배열: [{ name, context, size, rawFile, isLarge }] (최대 2개)
let attachedFiles = [];
let chatHistory = []; // 대화 기록 저장용 전역 배열

// 기본 제공되는 모델 세트 (요청에 따라 비움)
let defaultModels = [];

let customModels = []; // 사용자가 추가한 모델 세트
let currentActiveModel = null; // 현재 선택된 모델 객체 추적

// Claude 모델은 API Key 를 비워 두면 서버(backend/.env)의 ANTHROPIC_API_KEY 를 사용
function isClaudeModel(name) {
  return !!name && name.toLowerCase().startsWith("claude-");
}
function modelUsesServerKey(m) {
  return !!m && isClaudeModel(m.modelName) && (!m.routerModelName || isClaudeModel(m.routerModelName));
}

// 설정창 토글
btnToggleSettings.addEventListener('click', () => {
  const isHidden = settingsBody.classList.contains('hidden');
  if (isHidden) {
    settingsBody.classList.remove('hidden');
    settingsArrow.innerText = "▲";
  } else {
    settingsBody.classList.add('hidden');
    settingsArrow.innerText = "▼";
  }
});

// 크롬 저장소 연동 (최근 설정 및 대화 기록 불러오기)
document.addEventListener('DOMContentLoaded', () => {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['customModels', 'activeModelId', 'chatHistory'], (result) => {
      if (result.customModels) {
        customModels = result.customModels;
      }
      let activeId = result.activeModelId || null;
      renderModelSelect(activeId);

      // 대화 복구
      if (result.chatHistory && result.chatHistory.length > 0) {
        chatHistory = result.chatHistory;
        // 기존 환영 메시지 삭제
        chatContainer.innerHTML = "";

        chatHistory.forEach(msg => {
          addMessage(msg.text, msg.isUser, false, msg.logId, msg.userFeedback, msg.latencyMs);
        });
      }
    });
  } else {
    console.warn("Chrome storage API is not available.");
    renderModelSelect(null);
  }
});

// 셀렉트 박스 렌더링 함수
function renderModelSelect(activeId) {
  savedModelsSelect.innerHTML = "";
  const allModels = [...defaultModels, ...customModels];

  allModels.forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.id;
    const keyStatus = (m.apiKey || "").length > 5 ? "🔑" : (modelUsesServerKey(m) ? "서버 키" : "⚠️키 없음");
    opt.innerText = `${m.alias} [${keyStatus}]`;
    if (m.id === activeId) {
      opt.selected = true;
      currentActiveModel = m;
    }
    savedModelsSelect.appendChild(opt);
  });

  if (!currentActiveModel && allModels.length > 0) {
    currentActiveModel = allModels[0];
    savedModelsSelect.value = currentActiveModel.id;
  }

  // 커스텀 모델일 때만 수정/삭제 버튼 노출
  if (currentActiveModel && currentActiveModel.id.startsWith("custom_")) {
    btnEditModel.classList.remove('hidden');
    btnDeleteModel.classList.remove('hidden');
  } else {
    btnEditModel.classList.add('hidden');
    btnDeleteModel.classList.add('hidden');
  }
}

// 모델 변경 시 자동 저장 및 버튼 상태 변경
savedModelsSelect.addEventListener('change', () => {
  const selectedId = savedModelsSelect.value;
  const allModels = [...defaultModels, ...customModels];
  currentActiveModel = allModels.find(m => m.id === selectedId);

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.set({ activeModelId: selectedId });
  }

  if (currentActiveModel && currentActiveModel.id.startsWith("custom_")) {
    btnEditModel.classList.remove('hidden');
    btnDeleteModel.classList.remove('hidden');
  } else {
    btnEditModel.classList.add('hidden');
    btnDeleteModel.classList.add('hidden');
  }
  resetForm();
});

// 모델 삭제 로직 (수정)
btnDeleteModel.addEventListener('click', () => {
  if (!currentActiveModel || !currentActiveModel.id.startsWith("custom_")) return;

  if (confirm(`[${currentActiveModel.alias}] 모델 세트를 정말 삭제하시겠습니까?`)) {
    customModels = customModels.filter(m => m.id !== currentActiveModel.id);

    // 삭제 후 기본 모델 선택
    const nextActiveId = defaultModels[0]?.id || null;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        customModels: customModels,
        activeModelId: nextActiveId
      }, () => {
        renderModelSelect(nextActiveId);
        resetForm();
      });
    } else {
      renderModelSelect(nextActiveId);
      resetForm();
    }
  }
});

// 모델 수정 준비 로직
btnEditModel.addEventListener('click', () => {
  if (!currentActiveModel || !currentActiveModel.id.startsWith("custom_")) return;

  newModelAlias.value = currentActiveModel.alias;
  newRouterModelId.value = currentActiveModel.routerModelName || "";
  newModelId.value = currentActiveModel.modelName;
  newModelApiKey.value = currentActiveModel.apiKey || "";
  editModelId.value = currentActiveModel.id;

  formTitle.innerText = "✏️ AI 모델 세트 수정";
  btnAddModel.innerText = "수정완료";
  btnCancelEdit.classList.remove('hidden');

  // 수정 시 설정창이 열려있어야 함
  settingsBody.classList.remove('hidden');
  settingsArrow.innerText = "▲";
});

// 수정 취소 로직
btnCancelEdit.addEventListener('click', () => {
  resetForm();
});

// 입력 폼 초기화 함수
function resetForm() {
  newModelAlias.value = "";
  newRouterModelId.value = "";
  newModelId.value = "";
  newModelApiKey.value = "";
  editModelId.value = "";
  formTitle.innerText = "➕ 나만의 AI 모델 세트 추가";
  btnAddModel.innerText = "저장";
  btnCancelEdit.classList.add('hidden');
}

// 신규 추가 및 수정 저장 로직
btnAddModel.addEventListener('click', () => {
  const alias = newModelAlias.value.trim();
  const routerModelIdStr = newRouterModelId.value.trim();
  const modelId = newModelId.value.trim();
  const apiKey = newModelApiKey.value.trim();
  const editingId = editModelId.value;

  if (!alias || !modelId) {
    alert("구분용 이름과 실제 모델명을 입력해주세요.");
    return;
  }
  if (!apiKey && !modelUsesServerKey({ modelName: modelId, routerModelName: routerModelIdStr })) {
    alert("Gemini 모델은 API Key를 입력해주세요.\n(Claude 모델(claude-…)은 비워 두면 서버 키를 사용합니다.)");
    return;
  }

  let finalActiveId = "";

  if (editingId) {
    // 기존 데이터 업데이트
    const idx = customModels.findIndex(m => m.id === editingId);
    if (idx !== -1) {
      customModels[idx].alias = alias;
      customModels[idx].routerModelName = routerModelIdStr;
      customModels[idx].modelName = modelId;
      customModels[idx].apiKey = apiKey;
      delete customModels[idx].effort; // 추론 강도는 대시보드 환경 설정에서 관리
    }
    finalActiveId = editingId;
  } else {
    // 신규 등록 (라우터 모델명이 신규 등록 시 누락되던 문제 함께 수정)
    const newModel = {
      id: "custom_" + Date.now(),
      alias: alias,
      routerModelName: routerModelIdStr,
      modelName: modelId,
      apiKey: apiKey
    };
    customModels.push(newModel);
    finalActiveId = newModel.id;
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.set({
      customModels: customModels,
      activeModelId: finalActiveId
    }, () => {
      resetForm();
      renderModelSelect(finalActiveId);
      alert(`모델 세트가 성공적으로 ${editingId ? '수정' : '등록'}되었습니다.`);
    });
  } else {
    // 임시 메모리 저장 처리
    resetForm();
    renderModelSelect(finalActiveId);
    alert(`모델 세트가 ${editingId ? '수정' : '추가'}되었으나, 확장 프로그램 환경이 아니어 영구 저장되지 않습니다.`);
  }
});

function formatChatText(rawText) {
  if (!rawText) return '';
  // 1. HTML Escape
  let html = rawText.replace(/&/g, '&amp;')
                 .replace(/</g, '&lt;')
                 .replace(/>/g, '&gt;')
                 .replace(/"/g, '&quot;')
                 .replace(/'/g, '&#39;');
                 
  // 2. Bold (**text**)
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  
  // 3. 점검 결과 표시 색 (2026-11-20 공문 검토에도 확대)
  //    빨강: [불일치…] [수정 필요…] / 주황: [확인 필요…] [확인 권장…] / 초록: [일치…] [정상…]
  //    ([불일치] 를 먼저 바꿔야 [일치] 규칙과 겹치지 않음)
  const TAG_RED = 'bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded-md inline-block my-0.5 shadow-sm';
  const TAG_AMBER = 'bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded-md inline-block my-0.5 border border-amber-200';
  const TAG_GREEN = 'bg-emerald-50 text-emerald-600 font-bold px-1.5 py-0.5 rounded-md inline-block my-0.5 border border-emerald-200';
  html = html.replace(/\[((?:불일치|수정 ?필요)[^\]]*)\]/g, `<span class="${TAG_RED}">[$1]</span>`);
  html = html.replace(/\[(확인 ?(?:필요|권장)[^\]]*)\]/g, `<span class="${TAG_AMBER}">[$1]</span>`);
  html = html.replace(/\[((?:일치|정상)[^\]]*)\]/g, `<span class="${TAG_GREEN}">[$1]</span>`);
  // 지적 위치 꼬리표 (2026-12-03): "📄 수입결의서 › 증빙 칸 —" → 회색 꼬리표 (문서 여러 개 검토 시 어느 문서인지)
  const TAG_LOC = 'bg-slate-100 text-slate-600 font-semibold px-1.5 py-0.5 rounded-md inline-block my-0.5 border border-slate-200 text-[0.92em]';
  //   끝 표시: "—" 또는 ":" 또는 굵게 끝(</strong>) — 끝 표시는 그대로 둠
  html = html.replace(/📄\s*([^›<\n]{1,40}?)\s*›\s*([^—:<\n]{1,60}?)(?=\s*(?:—|:|<\/strong>))/g, `<span class="${TAG_LOC}">📄 $1 › $2</span>`);
  // 표 칸에 대괄호 없이 판정 낱말만 있을 때도 같은 색 (AI 가 대괄호를 빠뜨린 경우 대비)
  const cellTagClass = (t) => {
    if (/^(불일치|오류|수정 ?필요|틀림)$/.test(t)) return TAG_RED;
    if (/^(확인 ?필요|확인 ?권장|분석 ?제외)$/.test(t)) return TAG_AMBER;
    if (/^(일치|정상|맞음|이상 ?없음)$/.test(t)) return TAG_GREEN;
    return null;
  };

  // 4. Markdown Table Parsing
  const tableRegex = /(?:\|.*\|\n?)+/g;
  html = html.replace(tableRegex, (match) => {
    const lines = match.trim().split('\n');
    if (lines.length < 2) return match;
    
    // 두 번째 줄이 구분선(|---|---|)인지 확인
    const separatorLine = lines[1];
    if (!separatorLine.match(/\|[-:\s|]+\|/)) return match;
    
    const tableId = 'table-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    let tableHtml = `<div class="overflow-x-auto my-3 relative"><table id="${tableId}" class="min-w-full text-xs text-left border-collapse border border-gray-300 chat-table whitespace-nowrap shadow-sm">`;
    
    let isHeader = true;
    for (let i = 0; i < lines.length; i++) {
      if (i === 1) continue; // 구분선 줄 건너뛰기
      
      const line = lines[i].trim();
      if (!line) continue;
      
      // | 셀1 | 셀2 | -> 양끝 파이프 제거 후 분리
      const cells = line.replace(/^\||\|$/g, '').split('|');
      
      tableHtml += '<tr>';
      cells.forEach(cell => {
        const cellText = cell.trim();
        if (isHeader) {
          tableHtml += `<th class="px-3 py-2 bg-indigo-50 border border-gray-300 font-bold text-indigo-900">${cellText}</th>`;
        } else {
          const tagCls = cellTagClass(cellText.replace(/<[^>]+>/g, '').trim());
          const cellHtml = tagCls ? `<span class="${tagCls}">${cellText}</span>` : cellText;
          tableHtml += `<td class="px-3 py-2 border border-gray-300 bg-white text-gray-700">${cellHtml}</td>`;
        }
      });
      tableHtml += '</tr>';
      
      if (isHeader) isHeader = false;
    }
    tableHtml += `</table></div>`;
    
    // 테이블 하단에 엑셀 다운로드 버튼 추가
    tableHtml += `<div class="flex justify-end mt-1 mb-4"><button type="button" data-table-id="${tableId}" class="btn-download-excel flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95"><svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>엑셀로 다운로드 (CSV)</button></div>`;
    
    return tableHtml;
  });

  return html;
}

function addMessage(text, isUser = false, saveToStorage = true, logId = null, initialFeedback = null, latencyMs = null) {
  const msgDiv = document.createElement('div');
  msgDiv.className = `flex ${isUser ? 'justify-end' : 'justify-start'}`;

  const innerDiv = document.createElement('div');
  innerDiv.className = `group p-3 rounded-2xl shadow-sm max-w-[85%] leading-relaxed text-sm whitespace-pre-wrap word-break break-words relative ${isUser
    ? 'bg-indigo-600 text-white rounded-tr-none'
    : 'bg-white border border-gray-200 text-gray-700 rounded-tl-none'
    }`;
  innerDiv.innerHTML = isUser ? formatChatText(text) : formatChatText(text);

  // --- Copy Button SVG & Logic ---
  const getCopySvg = () => `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-3.5 h-3.5"><path stroke-linecap="round" stroke-linejoin="round" d="M15.666 3.888A2.25 2.25 0 0 0 13.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 0 1-.75.75H9a.75.75 0 0 1-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 0 1-2.25 2.25H6.75A2.25 2.25 0 0 1 4.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 0 1 1.927-.184" /></svg>`;
  const getCheckSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" class="w-3.5 h-3.5 text-emerald-500"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>`;

  const createCopyBtn = (textToCopy, isUserMsg) => {
    const btn = document.createElement('button');
    btn.className = `p-1.5 rounded transition-colors text-xs flex items-center justify-center ${isUserMsg
      ? 'text-indigo-300 hover:text-white hover:bg-indigo-500'
      : 'text-gray-400 hover:bg-gray-100 hover:text-gray-700'
      }`;
    btn.title = "텍스트 복사";
    btn.innerHTML = getCopySvg();
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(textToCopy);
        btn.innerHTML = getCheckSvg();
        setTimeout(() => { btn.innerHTML = getCopySvg(); }, 1500);
      } catch (err) {
        console.error('Failed to copy', err);
      }
    });
    return btn;
  };

  if (isUser) {
    const actionDiv = document.createElement('div');
    actionDiv.className = 'absolute -left-9 bottom-0 flex justify-end opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200';
    const userCopyBtn = createCopyBtn(text, true);
    userCopyBtn.className = 'p-1.5 rounded-full bg-white text-gray-400 hover:bg-gray-100 hover:text-gray-700 shadow border border-gray-200';
    actionDiv.appendChild(userCopyBtn);
    innerDiv.appendChild(actionDiv);
  } else if (logId) {
    const feedbackDiv = document.createElement('div');
    feedbackDiv.className = 'mt-2 pt-2 border-t border-gray-100 flex justify-end gap-1';

    const getThumbSvg = (type, isActive) => {
      const fillClass = isActive ? 'fill-current' : 'fill-transparent';
      if (type === 'UP') {
        return `<svg class="w-3.5 h-3.5 ${fillClass}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>`;
      } else {
        return `<svg class="w-3.5 h-3.5 ${fillClass}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>`;
      }
    };

    const upBtn = document.createElement('button');
    upBtn.className = `feedback-btn up p-1.5 rounded transition-colors text-xs ${initialFeedback === 'UP' ? 'bg-indigo-50 text-indigo-600 active' : 'text-gray-400 hover:bg-gray-100 hover:text-indigo-500'}`;
    upBtn.title = "이 답변이 도움이 되었습니다 (분석 제외)";
    upBtn.innerHTML = getThumbSvg('UP', initialFeedback === 'UP');

    const downBtn = document.createElement('button');
    downBtn.className = `feedback-btn down p-1.5 rounded transition-colors text-xs ${initialFeedback === 'DOWN' ? 'bg-rose-50 text-rose-600 active' : 'text-gray-400 hover:bg-gray-100 hover:text-rose-500'}`;
    downBtn.title = "이 답변이 부정확합니다 (분석 포함)";
    downBtn.innerHTML = getThumbSvg('DOWN', initialFeedback === 'DOWN');

    const handleFeedback = async (btn, type) => {
      try {
        const isActive = btn.classList.contains('active');
        const newType = isActive ? null : type;

        await fetch(`${BASE_URL}/logs/audit/${logId}/feedback`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ feedback: newType })
        });

        // UI Reset
        upBtn.className = 'feedback-btn up p-1.5 rounded transition-colors text-xs text-gray-400 hover:bg-gray-100 hover:text-indigo-500';
        downBtn.className = 'feedback-btn down p-1.5 rounded transition-colors text-xs text-gray-400 hover:bg-gray-100 hover:text-rose-500';
        upBtn.innerHTML = getThumbSvg('UP', false);
        downBtn.innerHTML = getThumbSvg('DOWN', false);

        // Update new state
        if (newType === 'UP') {
          upBtn.className = 'feedback-btn up p-1.5 rounded transition-colors text-xs bg-indigo-50 text-indigo-600 active';
          upBtn.innerHTML = getThumbSvg('UP', true);
        } else if (newType === 'DOWN') {
          downBtn.className = 'feedback-btn down p-1.5 rounded transition-colors text-xs bg-rose-50 text-rose-600 active';
          downBtn.innerHTML = getThumbSvg('DOWN', true);
        }

        // Update local storage history
        const chatItem = chatHistory.find(c => c.logId === logId);
        if (chatItem) {
          chatItem.userFeedback = newType;
          if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({ chatHistory: chatHistory });
          }
        }
      } catch (e) {
        console.error("피드백 전송 실패:", e);
      }
    };

    upBtn.addEventListener('click', () => handleFeedback(upBtn, 'UP'));
    downBtn.addEventListener('click', () => handleFeedback(downBtn, 'DOWN'));

    if (latencyMs) {
      const totalSeconds = latencyMs / 1000;
      let timeText;
      if (totalSeconds >= 60) {
        const mins = Math.floor(totalSeconds / 60);
        const secs = (totalSeconds % 60).toFixed(1);
        timeText = `${mins}분 ${secs}초 소요`;
      } else {
        timeText = `${totalSeconds.toFixed(1)}초 소요`;
      }
      const latencySpan = document.createElement('span');
      latencySpan.className = 'text-xs text-gray-400 mr-auto flex items-center font-medium';
      latencySpan.innerText = `⏱️ ${timeText}`;
      feedbackDiv.appendChild(latencySpan);
    }

    feedbackDiv.appendChild(createCopyBtn(text, false));
    feedbackDiv.appendChild(upBtn);
    feedbackDiv.appendChild(downBtn);
    innerDiv.appendChild(feedbackDiv);
  }

  msgDiv.appendChild(innerDiv);
  chatContainer.appendChild(msgDiv);
  chatContainer.scrollTop = chatContainer.scrollHeight;

  // 대화 기록을 스토리지에 동기화
  if (saveToStorage) {
    chatHistory.push({ text, isUser, logId, userFeedback: initialFeedback, latencyMs });
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ chatHistory: chatHistory });
    }
  }
}

async function sendMessage() {
  const text = chatInput.value.trim();

  if (!text) return;
  if (!currentActiveModel || (!currentActiveModel.apiKey && !modelUsesServerKey(currentActiveModel))) {
    alert("선택된 모델에 연결된 API Key가 없습니다.\n⚙️ 내 AI 모델 관리 패널에서 키가 포함된 모델을 추가하고 선택해주세요.");
    settingsBody.classList.remove('hidden');
    settingsArrow.innerText = "▲";
    return;
  }

  addMessage(text, true);
  chatInput.value = '';
  chatInput.style.height = 'auto';

  let endpoint = `${BASE_URL}/chat`;
  let bodyData;
  let headers = {
    'x-gemini-key': currentActiveModel.apiKey || ""
  };

  // 엑셀 파일이 첨부되었더라도, 사용자가 '채우기' 동작을 명시적으로 요구했을 때만 Autofill 모드로 동작
  const isAutofillIntent = /채워|작성|매핑|맵핑|생성|넣어|채우기|자동완성/.test(text);

  let combinedScrapedContext = "";
  if (scrapedWebContext) {
    combinedScrapedContext += "### [웹 화면 텍스트 스크랩]\n\n" + scrapedWebContext + "\n\n";
  }
  if (attachedFiles.length > 0) {
    attachedFiles.forEach((f, idx) => {
      combinedScrapedContext += `### [첨부 파일 ${idx + 1}] 파일명: ${f.name}\n\n${f.context}\n\n`;
    });
  }
  const combinedFileName = attachedFiles.map(f => f.name).join(', ');

  // [규칙] 파일 채우기(Autofill)는 파일이 정확히 1개이고 엑셀일 때만 수행 (2개 이상은 순수 비교분석 모드로 안전 동작)
  const canAutofill = (attachedFiles.length === 1 && attachedFiles[0].name.toLowerCase().endsWith('.xlsx') && isAutofillIntent);

  if (canAutofill) {
    endpoint = `${BASE_URL}/chat-excel-autofill`;
    const formData = new FormData();
    formData.append('file', attachedFiles[0].rawFile);
    formData.append('question', text);
    formData.append('user_role', 'staff');
    formData.append('model_name', currentActiveModel.modelName);
    if (currentActiveModel.routerModelName) {
      formData.append('router_model_name', currentActiveModel.routerModelName);
    }
    formData.append('history', JSON.stringify(chatHistory.slice(-6)));

    if (combinedScrapedContext) formData.append('scraped_context', combinedScrapedContext);
    if (combinedFileName) formData.append('scraped_file_name', combinedFileName);

    bodyData = formData;
    // [큰 문서 확인] 엑셀 채우기도 같은 파일·질문으로 재요청할 수 있도록 보관 (FormData 는 재전송 가능)
    lastChatRequest = { endpoint, headers: { ...headers }, formData, isAutofill: true };
  } else {
    headers['Content-Type'] = 'application/json';
    const payload = {
      question: text,
      user_role: 'staff',
      model_name: currentActiveModel.modelName,
      history: chatHistory.slice(-6)
    };
    if (currentActiveModel.routerModelName) {
      payload.router_model_name = currentActiveModel.routerModelName;
    }

    if (combinedScrapedContext) {
      payload.scraped_context = combinedScrapedContext;
      if (combinedFileName) {
        payload.scraped_file_name = combinedFileName;
      }
    }
    bodyData = JSON.stringify(payload);
    // [큰 문서 확인] 백엔드가 포함 여부를 물어오면 같은 요청을 결정값과 함께 다시 보내기 위해 보관
    lastChatRequest = { endpoint, headers: { ...headers }, payload, isAutofill: false };
  }

  await postChat(endpoint, headers, bodyData, isAutofillIntent);
}

// [큰 문서 확인] 마지막 /chat 요청 원본 (재요청 시 pending_id / large_doc_decision 만 추가)
let lastChatRequest = null;

// [큰 문서 확인] 사용자가 [포함/제외]를 선택하면 같은 질문을 결정값과 함께 재요청 (라우터 재호출 없음)
async function resumeLargeDocDecision(pendingId, decision) {
  if (!lastChatRequest) {
    addMessage("⚠️ 이전 요청 정보를 찾을 수 없습니다. 다시 질문해 주세요.", false, false);
    return;
  }
  // 이번 요청 정보는 그대로 유지 (포함 시 한도 초과로 취소되면 제외로 다시 시도할 수 있도록)
  if (lastChatRequest.isAutofill) {
    // 엑셀 채우기: 원본 FormData(첨부 엑셀 포함)를 복사하고 결정값만 추가
    const fd = new FormData();
    for (const [k, v] of lastChatRequest.formData.entries()) {
      if (k !== 'pending_id' && k !== 'large_doc_decision') fd.append(k, v);
    }
    fd.append('pending_id', pendingId);
    fd.append('large_doc_decision', decision);
    return await postChat(lastChatRequest.endpoint, lastChatRequest.headers, fd, true);
  }
  const payload = { ...lastChatRequest.payload, pending_id: pendingId, large_doc_decision: decision };
  return await postChat(lastChatRequest.endpoint, lastChatRequest.headers, JSON.stringify(payload), false);
}

// [큰 문서 확인] 확인 말풍선 + [포함하고 진행] [제외하고 진행] 버튼
function showLargeDocConfirm(data) {
  addMessage(data.message || "AI가 큰 문서를 참고하려 합니다. 포함할까요?", false, false);
  const lastBubble = chatContainer.lastElementChild.querySelector('.bg-white');
  if (!lastBubble) return;
  const btnWrap = document.createElement('div');
  btnWrap.className = 'mt-2 pt-2 border-t border-gray-100 flex justify-end gap-2';
  const mkBtn = (label, decision, cls) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 ${cls}`;
    b.innerText = label;
    b.addEventListener('click', async () => {
      btnWrap.querySelectorAll('button').forEach(x => x.disabled = true);
      b.innerText = label + ' ✓';
      const status = await resumeLargeDocDecision(data.pending_id, decision);
      // 성공 외(예: 포함 → 토큰 한도 초과 취소, 네트워크 오류)에는 다른 선택지로 다시 시도할 수 있게 버튼을 되살림
      if (status !== 'success') {
        btnWrap.querySelectorAll('button').forEach(x => x.disabled = false);
        b.innerText = label;
      }
    });
    return b;
  };
  btnWrap.appendChild(mkBtn('포함하고 진행', 'include', 'bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-50'));
  btnWrap.appendChild(mkBtn('제외하고 진행', 'exclude', 'bg-indigo-600 hover:bg-indigo-700 text-white'));

  // [취소] AI 호출 없이 종료 (서버에 보관된 라우터 판단은 15분 후 자동 만료)
  const btnCancel = document.createElement('button');
  btnCancel.type = 'button';
  btnCancel.className = 'px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 bg-gray-100 border border-gray-300 text-gray-600 hover:bg-gray-200';
  btnCancel.innerText = '취소';
  btnCancel.addEventListener('click', () => {
    btnWrap.querySelectorAll('button').forEach(x => x.disabled = true);
    btnCancel.innerText = '취소됨 ✓';
    addMessage("요청을 취소했습니다. (AI 호출 없음) 질문을 바꾸거나 문서를 지정해서 다시 보내 주세요.", false, false);
  });
  btnWrap.appendChild(btnCancel);
  lastBubble.appendChild(btnWrap);
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

// [조건 값 확인] 질문의 값(예: '정시')이 실제 DB 값 여러 개와 비슷할 때 값마다 하나를 고르고 같은 질문을 다시 요청 (라우터 재호출 없음)
function showValueChoiceConfirm(data) {
  addMessage(data.message || "조회할 값을 골라 주세요.", false, false);
  const lastBubble = chatContainer.lastElementChild.querySelector('.bg-white');
  if (!lastBubble) return;
  const wrap = document.createElement('div');
  wrap.className = 'mt-2 pt-2 border-t border-gray-100 space-y-3 text-[11px]';
  const stamp = Date.now();
  const groups = [];
  (data.items || []).forEach((it, i) => {
    const box = document.createElement('div');
    const q = document.createElement('div');
    q.className = 'font-bold text-gray-700 mb-1';
    q.innerText = `${it.column} '${it.given}'`;
    box.appendChild(q);
    const name = `vc-${stamp}-${i}`;
    [...(it.candidates || []), '__ALL__', it.given].forEach((o, j) => {
      const lb = document.createElement('label');
      lb.className = 'flex items-start gap-1.5 py-0.5 cursor-pointer text-gray-700';
      const rb = document.createElement('input');
      rb.type = 'radio'; rb.name = name; rb.value = o; rb.className = 'mt-0.5';
      if (j === 0) rb.checked = true;
      const sp = document.createElement('span');
      sp.innerText = o === '__ALL__' ? '위 값 모두 포함' : o === it.given ? `'${o}' 그대로 (바꾸지 않음)` : o;
      lb.appendChild(rb); lb.appendChild(sp);
      box.appendChild(lb);
    });
    groups.push({ given: it.given, name });
    wrap.appendChild(box);
  });
  const btnRow = document.createElement('div');
  btnRow.className = 'flex justify-end gap-2';
  const btnGo = document.createElement('button');
  btnGo.type = 'button';
  btnGo.className = 'px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 bg-indigo-600 hover:bg-indigo-700 text-white';
  btnGo.innerText = '이 값으로 조회';
  const btnCancel = document.createElement('button');
  btnCancel.type = 'button';
  btnCancel.className = 'px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 bg-gray-100 border border-gray-300 text-gray-600 hover:bg-gray-200';
  btnCancel.innerText = '취소';
  const setDisabled = (v) => wrap.querySelectorAll('input, button').forEach(x => x.disabled = v);
  btnGo.addEventListener('click', async () => {
    const choices = {};
    groups.forEach(g => {
      const sel = wrap.querySelector(`input[name="${g.name}"]:checked`);
      if (sel) choices[g.given] = sel.value;
    });
    if (!lastChatRequest || lastChatRequest.isAutofill) {
      addMessage("⚠️ 이전 요청 정보를 찾을 수 없습니다. 같은 질문을 다시 보내 주세요.", false, false);
      return;
    }
    setDisabled(true);
    btnGo.innerText = '이 값으로 조회 ✓';
    const payload = { ...lastChatRequest.payload, pending_id: data.pending_id, value_choices: choices };
    const status = await postChat(lastChatRequest.endpoint, lastChatRequest.headers, JSON.stringify(payload), false);
    if (status !== 'success' && status !== 'confirm_large_docs') {
      setDisabled(false);
      btnGo.innerText = '이 값으로 조회';
    }
  });
  btnCancel.addEventListener('click', () => {
    setDisabled(true);
    btnCancel.innerText = '취소됨 ✓';
    addMessage("요청을 취소했습니다. (최종 AI 호출 없음)", false, false);
  });
  btnRow.appendChild(btnGo); btnRow.appendChild(btnCancel);
  wrap.appendChild(btnRow);
  lastBubble.appendChild(wrap);
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

// [채우기 기준 확인] 고른 기준으로 같은 엑셀·질문을 다시 요청 (대응표만 바뀌면 라우터 재호출 없음)
async function resumeExcelChoices(req, pendingId, choices, saveDefault) {
  if (!req || !req.isAutofill) {
    addMessage("⚠️ 이전 엑셀 채우기 요청 정보를 찾을 수 없습니다. 다시 요청해 주세요.", false, false);
    return;
  }
  const skip = ['pending_id', 'large_doc_decision', 'excel_choice_id', 'excel_choices', 'save_default'];
  const fd = new FormData();
  for (const [k, v] of req.formData.entries()) {
    if (!skip.includes(k)) fd.append(k, v);
  }
  fd.append('excel_choice_id', pendingId);
  fd.append('excel_choices', JSON.stringify(choices));
  fd.append('save_default', saveDefault ? 'true' : 'false');
  return await postChat(req.endpoint, req.headers, fd, true);
}

// [채우기 기준 확인] 기준마다 선택지(라디오) + 직접 입력 + [다음에도 이 기준 사용] + [이 기준으로 채우기]
function showExcelChoiceConfirm(data, req, title) {
  addMessage(title || data.message || "채우기 기준을 골라 주세요.", false, false);
  const lastBubble = chatContainer.lastElementChild.querySelector('.bg-white');
  if (!lastBubble) return;
  const wrap = document.createElement('div');
  wrap.className = 'mt-2 pt-2 border-t border-gray-100 space-y-3 text-[11px]';
  const stamp = Date.now();
  const groups = [];
  (data.decisions || []).forEach((d, i) => {
    const box = document.createElement('div');
    const q = document.createElement('div');
    q.className = 'font-bold text-gray-700 mb-1';
    q.innerText = d.question || d.topic;
    box.appendChild(q);
    const name = `xc-${stamp}-${i}`;
    const opts = [...(d.options || [])];
    if (d.applied && !opts.includes(d.applied)) opts.unshift(d.applied);
    opts.forEach(o => {
      const lb = document.createElement('label');
      lb.className = 'flex items-start gap-1.5 py-0.5 cursor-pointer text-gray-700';
      const rb = document.createElement('input');
      rb.type = 'radio'; rb.name = name; rb.value = o; rb.className = 'mt-0.5';
      if (o === d.applied) rb.checked = true;
      const sp = document.createElement('span');
      sp.innerText = o + (o === d.applied ? '  (현재 적용)' : '');
      lb.appendChild(rb); lb.appendChild(sp);
      box.appendChild(lb);
    });
    const lbc = document.createElement('label');
    lbc.className = 'flex items-center gap-1.5 py-0.5 text-gray-700';
    const rbc = document.createElement('input');
    rbc.type = 'radio'; rbc.name = name; rbc.value = '__custom__';
    const inp = document.createElement('input');
    inp.type = 'text'; inp.placeholder = '직접 입력';
    inp.className = 'flex-1 border border-gray-300 rounded px-1.5 py-0.5 text-[11px]';
    inp.addEventListener('focus', () => { rbc.checked = true; });
    lbc.appendChild(rbc); lbc.appendChild(inp);
    box.appendChild(lbc);
    groups.push({ topic: d.topic, name, input: inp });
    wrap.appendChild(box);
  });

  const saveLb = document.createElement('label');
  saveLb.className = 'flex items-center gap-1.5 text-gray-600';
  const saveCb = document.createElement('input');
  saveCb.type = 'checkbox';
  const saveSp = document.createElement('span');
  saveSp.innerText = '다음에도 이 기준 사용 (사전지식 [통계 기본 기준]에 저장 · 쿼리 요청에도 적용)';
  saveLb.appendChild(saveCb); saveLb.appendChild(saveSp);
  wrap.appendChild(saveLb);

  const btnRow = document.createElement('div');
  btnRow.className = 'flex justify-end gap-2';
  const btnGo = document.createElement('button');
  btnGo.type = 'button';
  btnGo.className = 'px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 bg-indigo-600 hover:bg-indigo-700 text-white';
  btnGo.innerText = '이 기준으로 채우기';
  const btnCancel = document.createElement('button');
  btnCancel.type = 'button';
  btnCancel.className = 'px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 bg-gray-100 border border-gray-300 text-gray-600 hover:bg-gray-200';
  btnCancel.innerText = '취소';
  const setDisabled = (v) => wrap.querySelectorAll('input, button').forEach(x => x.disabled = v);

  btnGo.addEventListener('click', async () => {
    const choices = groups.map(g => {
      const sel = wrap.querySelector(`input[name="${g.name}"]:checked`);
      let ans = sel ? sel.value : '';
      if (ans === '__custom__') ans = g.input.value.trim();
      return { topic: g.topic, answer: ans };
    }).filter(c => c.answer);
    if (choices.length !== groups.length) {
      alert('모든 기준을 골라 주세요. (직접 입력을 골랐다면 내용을 적어 주세요)');
      return;
    }
    setDisabled(true);
    btnGo.innerText = '이 기준으로 채우기 ✓';
    const status = await resumeExcelChoices(req, data.pending_id, choices, saveCb.checked);
    if (status !== 'success' && status !== 'confirm_excel_options') {
      setDisabled(false);
      btnGo.innerText = '이 기준으로 채우기';
    }
  });
  btnCancel.addEventListener('click', () => {
    setDisabled(true);
    btnCancel.innerText = '취소됨 ✓';
    addMessage("엑셀 채우기를 취소했습니다. 질문에 기준을 적어 다시 요청할 수도 있습니다.", false, false);
  });
  btnRow.appendChild(btnGo); btnRow.appendChild(btnCancel);
  wrap.appendChild(btnRow);
  lastBubble.appendChild(wrap);
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

// 요청 전송 + 로딩 UI + 응답 처리 (일반 질문 / 큰 문서 확인 후 재요청 공용)
async function postChat(endpoint, headers, bodyData, isAutofillIntent) {
  btnSend.disabled = true;
  chatInput.disabled = true;

  currentAbortController = new AbortController();
  btnSend.classList.add('hidden');
  btnStop.classList.remove('hidden');

  const loadingId = 'loading-' + Date.now();
  const loadingDiv = document.createElement('div');
  loadingDiv.id = loadingId;
  loadingDiv.className = 'flex justify-start items-center gap-2 text-xs font-bold text-indigo-500 p-2 ml-1';
  
  let rModel = currentActiveModel.routerModelName || currentActiveModel.modelName;
  let fModel = currentActiveModel.modelName;
  let loadingMsg = (rModel === fModel) 
    ? `AI(${fModel})가 규정과 DB를 검토 중입니다...` 
    : `라우터AI(${rModel})와 분석AI(${fModel})가 DB와 규정을 검토 중입니다...`;

  loadingDiv.innerHTML = `
    <span class="w-3 h-3 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></span>
    <span>${loadingMsg} <span id="timer-${loadingId}" class="text-orange-500 ml-1">(0초 경과)</span></span>
  `;
  chatContainer.appendChild(loadingDiv);
  chatContainer.scrollTop = chatContainer.scrollHeight;

  // [NEW] 로딩 타이머 시작
  let secondsPassed = 0;
  const timerInterval = setInterval(() => {
    secondsPassed++;
    const timerSpan = document.getElementById(`timer-${loadingId}`);
    if (timerSpan) {
      if (secondsPassed >= 60) {
        const mins = Math.floor(secondsPassed / 60);
        const secs = secondsPassed % 60;
        timerSpan.innerText = `(${mins}분 ${secs}초 경과)`;
      } else {
        timerSpan.innerText = `(${secondsPassed}초 경과)`;
      }
    }
  }, 1000);

  let resultStatus = null; // 호출 측(큰 문서 확인 버튼)에서 결과에 따라 버튼을 다시 활성화하기 위해 반환
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: headers,
      body: bodyData,
      signal: currentAbortController.signal
    });

    const data = await response.json();
    resultStatus = data.status || 'error';

    if (data.status === 'success') {
      const finalAnswer = data.answer ? data.answer.replace(/\$\\rightarrow\$/g, '→').replace(/\\rightarrow/g, '→') : '';
      addMessage(finalAnswer, false, true, data.log_id, null, data.latency_ms);
      
      // [NEW] 원본 데이터(full_data)가 존재하면 다운로드 버튼 생성
      if (data.full_data && data.full_data.length > 0) {
        if (!window.sqlFullDataCache) window.sqlFullDataCache = {};
        window.sqlFullDataCache[data.log_id] = data.full_data;
        
        const lastBubble = chatContainer.lastElementChild.querySelector('.bg-indigo-50, .bg-gray-100');
        if (lastBubble) {
          let btnText = `원본 엑셀 다운로드 (${data.full_data.length}건)`;
          if (data.total_sql_count && data.fetched_sql_count && data.total_sql_count > data.fetched_sql_count) {
            btnText = `원본 엑셀 다운로드 (${data.fetched_sql_count.toLocaleString()}건 / 총 ${data.total_sql_count.toLocaleString()}건)`;
          }
          const btnHtml = `<div class="mt-2 pt-2 border-t border-indigo-100 flex justify-end">
            <button type="button" data-log-id="${data.log_id}" class="btn-download-full-excel flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
              ${btnText}
            </button>
          </div>`;
          lastBubble.insertAdjacentHTML('beforeend', btnHtml);
        }
      }
      
      // 엑셀 생성 결과가 있으면 다운로드 실행
      if (data.excel_base64) {
        const byteCharacters = atob(data.excel_base64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.excel_filename || "AutoFilled.xlsx";
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      }

      // [기준 바꿔서 다시 채우기] 격자 채우기 결과에 계산 기준이 있으면 버튼 추가 (15분간 라우터 재호출 없이 다시 채움)
      if (data.criteria_pending_id && data.decisions && data.decisions.length > 0) {
        const reqSnapshot = lastChatRequest;
        const resBubble = chatContainer.lastElementChild.querySelector('.bg-indigo-50, .bg-gray-100, .bg-white');
        if (resBubble) {
          const row = document.createElement('div');
          row.className = 'mt-2 pt-2 border-t border-indigo-100 flex justify-end';
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'px-3 py-1.5 text-[11px] font-bold rounded shadow-sm transition-colors active:scale-95 bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-50';
          b.innerText = '기준 바꿔서 다시 채우기';
          b.addEventListener('click', () => {
            showExcelChoiceConfirm({ pending_id: data.criteria_pending_id, decisions: data.decisions }, reqSnapshot,
              "🧮 바꿀 기준을 고르세요. (현재 적용된 기준이 선택되어 있습니다)");
          });
          row.appendChild(b);
          resBubble.appendChild(row);
        }
      }

      if (!isAutofillIntent) {
        resetWebScrapState();
        resetFileUploadState();
      }
    } else if (data.status === 'confirm_excel_options') {
      // [채우기 기준 확인] 질문·기본값에 없는 계산 기준을 채우기 전에 묻습니다. (대화 기록에는 저장하지 않음)
      showExcelChoiceConfirm(data, lastChatRequest);
    } else if (data.status === 'confirm_large_docs') {
      // [큰 문서 확인] 최종 AI 호출 전에 큰 문서 포함 여부를 사용자에게 묻습니다. (대화 기록에는 저장하지 않음)
      showLargeDocConfirm(data);
    } else if (data.status === 'confirm_values') {
      // [조건 값 확인] 질문의 값이 실제 DB 값 여러 개와 비슷할 때 고르게 함 (대화 기록에는 저장하지 않음)
      showValueChoiceConfirm(data);
    } else if (data.status === 'cancelled') {
      // [토큰 한도 초과 / 확인 만료] 백엔드가 API 호출 전에 취소한 경우 (과금 없음, 대화 기록에는 저장하지 않음)
      addMessage(data.message || "⛔ 입력 토큰 한도 초과로 AI 호출을 취소했습니다.", false, false);
    } else {
      addMessage("오류가 발생했습니다: " + data.detail, false, true);
    }
  } catch (error) {
    if (error.name === 'AbortError') {
      addMessage("⚠️ 답변 생성이 사용자에 의해 취소되었습니다.", false, false);
    } else {
      addMessage("서버 연결에 실패했습니다. 파이썬 백엔드 서버가 켜져 있는지 확인하세요.");
    }
  } finally {
    clearInterval(timerInterval); // 타이머 안전 종료
    const ld = document.getElementById(loadingId);
    if (ld) ld.remove(); // 로딩 UI 제거

    btnStop.classList.add('hidden');
    btnSend.classList.remove('hidden');
    btnSend.disabled = false;
    chatInput.disabled = false;
    chatInput.focus();
    currentAbortController = null;
  }
  return resultStatus;
}

chatInput.addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = (this.scrollHeight) + 'px';
});

chatInput.addEventListener('keydown', (e) => {
  // [예상 질문] 입력창이 비어 있고 예상 질문이 있으면 Tab 으로 채움 (그 외에는 Tab 기본 동작)
  if (e.key === 'Tab' && !e.shiftKey && !e.isComposing && suggestedQuestion && !chatInput.value.trim()) {
    e.preventDefault();
    chatInput.value = suggestedQuestion;
    chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
    chatInput.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

btnSend.addEventListener('click', sendMessage);

btnStop.addEventListener('click', () => {
  if (currentAbortController) {
    currentAbortController.abort();
  }
});

// 대화 내역 초기화(비우기)
btnClearChat.addEventListener('click', () => {
  if (confirm("이전 대화 기록을 모두 삭제하시겠습니까?")) {
    chatHistory = [];
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ chatHistory: [] }, () => {
        chatContainer.innerHTML = "";
        addDefaultWelcomeMessage();
        resetWebScrapState();
        resetFileUploadState();
      });
    } else {
      chatContainer.innerHTML = "";
      addDefaultWelcomeMessage();
      resetWebScrapState();
      resetFileUploadState();
    }
  }
});

// 기본 웰컴 메시지 출력 함수
function addDefaultWelcomeMessage() {
  const welcomeDiv = document.createElement('div');
  welcomeDiv.className = 'flex justify-start';
  welcomeDiv.innerHTML = `
    <div
        class="bg-white border border-gray-200 text-gray-700 p-3 rounded-2xl rounded-tl-none shadow-sm max-w-[85%] leading-relaxed text-sm">
        안녕하세요! 교직원 전용 업무 헬퍼입니다.<br />질문을 입력하시거나, 현재 화면을 스크랩하여 검토를 지시해 주세요.
      </div>
  `;
  chatContainer.appendChild(welcomeDiv);
}

// 웹 화면 스크랩 초기화 함수
function resetWebScrapState() {
  scrapedWebContext = "";
  btnScrap.innerHTML = "📄 스크랩";
  btnScrap.className = "text-[11px] font-bold px-2.5 py-1.5 bg-slate-100 text-slate-600 hover:bg-slate-200 rounded-md border border-slate-300 transition-colors flex items-center gap-1 shadow-sm active:scale-95";
  if (scrapStatus) {
    scrapStatus.classList.add('hidden');
  }
  updatePlaceholder();
}

// [NEW] 다중 첨부 파일 칩 렌더링 함수
function renderFileChips() {
  if (!uploadStatusContainer) return;
  uploadStatusContainer.innerHTML = "";

  let hasLargeFile = false;

  attachedFiles.forEach((fileItem, index) => {
    if (fileItem.isLarge) hasLargeFile = true;

    const chip = document.createElement('span');
    chip.className = "text-[11px] text-lime-900 font-extrabold bg-lime-100 px-2 py-1 rounded-md border border-lime-300 flex items-center gap-1.5 shadow-sm";
    
    const nameSpan = document.createElement('span');
    nameSpan.className = "truncate max-w-[110px]";
    nameSpan.innerText = fileItem.name;
    nameSpan.title = fileItem.name;
    chip.appendChild(nameSpan);

    if (fileItem.isLarge) {
      const warnBadge = document.createElement('span');
      warnBadge.className = "text-[9px] bg-amber-200 text-amber-900 px-1 py-0.2 rounded font-bold";
      warnBadge.innerText = "대용량";
      warnBadge.title = `파일 크기: 약 ${(fileItem.size / (1024 * 1024)).toFixed(1)}MB`;
      chip.appendChild(warnBadge);
    }

    const delBtn = document.createElement('button');
    delBtn.className = "hover:text-rose-600 font-extrabold px-0.5 cursor-pointer text-slate-400 hover:scale-110 transition-all";
    delBtn.innerText = "✕";
    delBtn.title = `'${fileItem.name}' 제거`;
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeFile(index);
    });
    chip.appendChild(delBtn);

    uploadStatusContainer.appendChild(chip);
  });

  // 대용량 경고 메시지 토글
  if (uploadWarningMsg) {
    if (hasLargeFile) {
      uploadWarningMsg.classList.remove('hidden');
    } else {
      uploadWarningMsg.classList.add('hidden');
    }
  }

  // 업로드 버튼 문구 및 스타일 업데이트
  if (attachedFiles.length === 0) {
    btnUpload.innerHTML = "📎 파일 첨부";
    btnUpload.className = "text-[11px] font-bold px-2.5 py-1.5 bg-indigo-100 text-indigo-700 hover:bg-indigo-200 rounded-md border border-indigo-300 transition-colors flex items-center gap-1 shadow-sm active:scale-95";
  } else if (attachedFiles.length === 1) {
    btnUpload.innerHTML = "📎 파일 1개 (+추가)";
    btnUpload.className = "text-[11px] font-extrabold px-2.5 py-1.5 bg-lime-400 text-lime-950 hover:bg-lime-500 rounded-md border border-lime-500 transition-colors flex items-center gap-1 shadow-sm active:scale-95";
  } else {
    btnUpload.innerHTML = "📎 파일 2개 (최대)";
    btnUpload.className = "text-[11px] font-extrabold px-2.5 py-1.5 bg-lime-400 text-lime-950 hover:bg-lime-500 rounded-md border border-lime-500 transition-colors flex items-center gap-1 shadow-sm active:scale-95";
  }

  updatePlaceholder();
}

function removeFile(index) {
  attachedFiles.splice(index, 1);
  fileUploadInput.value = "";
  renderFileChips();
}

// 파일 첨부 초기화 함수
function resetFileUploadState() {
  attachedFiles = [];
  fileUploadInput.value = "";
  renderFileChips();
}

// [예상 질문] 첨부·스크랩 상태에 맞는 질문을 회색 안내로 보여 주고, 입력창이 비었을 때 Tab 을 누르면 그대로 채움 (2026-12-03)
let suggestedQuestion = '';

function updatePlaceholder() {
  if (attachedFiles.length === 2 && scrapedWebContext) {
    suggestedQuestion = "첨부된 2개 파일과 스크랩된 공문을 비교 분석해줘";
  } else if (attachedFiles.length === 2) {
    suggestedQuestion = "첨부된 2개 파일을 비교 분석해줘";
  } else if (attachedFiles.length === 1 && scrapedWebContext) {
    suggestedQuestion = "첨부된 파일과 스크랩된 공문을 비교 분석해줘";
  } else if (attachedFiles.length === 1) {
    suggestedQuestion = "첨부한 파일 내용을 검토하고 수정할 곳이 있으면 알려줘";
  } else if (scrapedWebContext) {
    suggestedQuestion = "스크랩된 공문을 검토하고 수정할 곳이 있으면 알려줘";
  } else {
    suggestedQuestion = '';
  }
  chatInput.placeholder = suggestedQuestion
    ? `${suggestedQuestion}  (Tab)`
    : "질문을 입력하세요... (Shift+Enter로 줄바꿈)";
}

// 탭 활성화 감지하여 스크랩 상태 초기화
if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onActivated && chrome.tabs.onUpdated) {
  chrome.tabs.onActivated.addListener((activeInfo) => {
    if (scrapedWebContext) resetWebScrapState();
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'loading' && scrapedWebContext) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs.length > 0 && tabs[0].id === tabId) {
          resetWebScrapState();
        }
      });
    }
  });
}

btnScrap.addEventListener('click', async () => {
  // 일반 웹 브라우저(iframe) 환경인 경우 브라우저 보안 제약 안내
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query || !chrome.scripting) {
    alert("ℹ️ 웹 테스트 대시보드 환경에서는 브라우저 보안 정책상 다른 탭 화면을 강제 스크랩할 수 없습니다.\n\n정확한 1:1 대조 및 검토 테스트를 원하시면 파일 첨부(📎) 기능을 이용하시거나, 실제 크롬 확장 프로그램을 구동하여 사용해 주시기 바랍니다!");
    return;
  }

  // 이미 스크랩된 상태라면 해제 (토글 오프)
  if (scrapedWebContext) {
    resetWebScrapState();
    return;
  }

  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    func: () => {
      const tables = Array.from(document.querySelectorAll('table'));
      const originalPlaceholders = [];

      tables.forEach((table) => {
        if (!table.parentNode) return;

        let markdownTable = '\n\n';
        const rows = table.querySelectorAll('tr');
        if (rows.length === 0) return;

        // 가상 격자(2D Grid) 생성
        const grid = [];
        
        rows.forEach((row, rowIndex) => {
          const cells = row.querySelectorAll('th, td');
          if (!grid[rowIndex]) grid[rowIndex] = [];
          
          let colIndex = 0;
          cells.forEach(cell => {
             // 현재 행에서 빈 셀 찾기 (이전 행의 rowspan으로 인해 이미 채워져 있을 수 있음)
             while (grid[rowIndex][colIndex] !== undefined) {
                 colIndex++;
             }
             
             let cellText = cell.innerText.replace(/\s+/g, ' ').trim();
             const rowspan = parseInt(cell.getAttribute('rowspan')) || 1;
             const colspan = parseInt(cell.getAttribute('colspan')) || 1;
             
             // [안전장치] HTML 코딩 오류(rowspan 초과) 방어: 부모 섹션(thead, tbody 등)의 경계를 넘지 못하게 차단
             const parentSection = cell.closest('thead, tbody, tfoot') || table;
             const sectionRows = Array.from(parentSection.children).filter(child => child.tagName === 'TR');
             const sectionRowIndex = sectionRows.indexOf(row);
             // 현재 셀이 속한 섹션에서 아래로 남은 실제 줄 수까지만 병합 허용
             const maxRowspan = sectionRowIndex >= 0 ? Math.min(rowspan, sectionRows.length - sectionRowIndex) : rowspan;
             
             // 병합된 범위만큼 격자에 텍스트 반복 채우기 (AI 문맥 인지용)
             for (let r = 0; r < maxRowspan; r++) {
                 for (let c = 0; c < colspan; c++) {
                     if (!grid[rowIndex + r]) grid[rowIndex + r] = [];
                     grid[rowIndex + r][colIndex + c] = cellText;
                 }
             }
             colIndex += colspan;
          });
        });
        
        // 격자(Grid)를 마크다운 표로 변환
        grid.forEach((rowArray, rIdx) => {
           let rowText = '|';
           // 배열의 빈 요소가 생길 수 있으므로 최대 길이를 구함
           const maxCols = rowArray.length;
           for (let i = 0; i < maxCols; i++) {
               const text = rowArray[i] || '';
               rowText += ` ${text} |`;
           }
           markdownTable += rowText + '\n';
           
           // 헤더 구분선 추가
           if (rIdx === 0 && grid.length > 1) {
               let separator = '|';
               for (let i = 0; i < maxCols; i++) {
                   separator += ' --- |';
               }
               markdownTable += separator + '\n';
           }
        });
        markdownTable += '\n';

        const placeholder = document.createElement('div');
        placeholder.innerText = markdownTable;

        originalPlaceholders.push({
          parent: table.parentNode,
          table: table,
          placeholder: placeholder
        });

        table.parentNode.replaceChild(placeholder, table);
      });

      let text = document.body.innerText;
      
      // [개선] 전자결재 시스템 UI (이전/다음 문서) 등 불필요한 내비게이션 텍스트 제거
      text = text.split('\n')
                 .filter(line => !line.trim().startsWith('이전 '))
                 .filter(line => !line.trim().startsWith('다음 '))
                 .join('\n');
                 
      originalPlaceholders.forEach(item => {
        if (item.parent && item.placeholder.parentNode) {
          item.parent.replaceChild(item.table, item.placeholder);
        }
      });

      text = text.replace(/\n{3,}/g, '\n\n');
      return text.trim();
    }
  }, (results) => {
    if (results && results.length > 0) {
      const combinedText = results.map(r => r.result).filter(t => t && t.trim().length > 0).join('\n\n');
      resetWebScrapState(); // 기존 상태 초기화

      scrapedWebContext = combinedText.substring(0, 50000);
      btnScrap.innerHTML = "✅ 스크랩 완료";
      btnScrap.className = "text-[11px] font-bold px-2.5 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 rounded-md border border-emerald-700 transition-colors flex items-center gap-1 shadow-sm active:scale-95";
      updatePlaceholder();
      chatInput.focus();
    } else {
      alert("페이지의 텍스트를 가져올 수 없습니다.");
    }
  });
});

// --- 파일 첨부 로직 ---
btnUpload.addEventListener('click', () => {
  fileUploadInput.click();
});

// btn-autofill-excel 삭제됨에 따라 관련 로직 완전히 제거

// 파일 업로드 처리 공통 함수
// 파일 업로드 처리 공통 함수
async function processFile(file) {
  if (!file) return;

  if (attachedFiles.length >= 2) {
    alert("⚠️ 파일은 최대 2개까지만 첨부할 수 있습니다.\n새 파일을 첨부하려면 기존 파일의 ✕ 버튼을 눌러 제거해 주세요.");
    fileUploadInput.value = "";
    return;
  }

  // 중복 파일 체크
  if (attachedFiles.some(f => f.name === file.name && f.size === file.size)) {
    alert(`'${file.name}' 파일은 이미 첨부되어 있습니다.`);
    fileUploadInput.value = "";
    return;
  }

  // 드래그 앤 드롭 시 확장자 필터링 안전 검증
  const filename = file.name.toLowerCase();
  if (!['.pdf', '.txt', '.csv', '.xlsx', '.hwp', '.hwpx'].some(ext => filename.endsWith(ext))) {
    alert("현재는 PDF, TXT, CSV, XLSX, 한글(HWP·HWPX) 파일만 지원합니다.");
    fileUploadInput.value = "";
    return;
  }

  chatInput.disabled = true;
  chatInput.placeholder = `'${file.name}' 파일에서 텍스트 및 표를 추출 중입니다...`;

  const formData = new FormData();
  formData.append('file', file);

  try {
    const response = await fetch(`${BASE_URL}/parse-file`, {
      method: 'POST',
      body: formData
    });

    const data = await response.json();

    if (data.status === 'success') {
      const parsedText = data.text.substring(0, 50000); // 파싱된 텍스트 저장 (최대 50000자)
      const isLarge = (file.size >= 2 * 1024 * 1024) || (parsedText.length >= 30000);

      attachedFiles.push({
        name: file.name,
        context: parsedText,
        size: file.size,
        rawFile: file,
        isLarge: isLarge
      });

      renderFileChips();
    } else {
      const xlsTip = filename.endsWith('.xlsx') ? "\n(혹시 옛날 .xls 파일을 이름만 .xlsx로 바꾸셨다면 엑셀에서 '다른 이름으로 저장'을 해주세요!)" : "";
      addMessage("⚠️ 파일 첨부 실패: " + data.detail + xlsTip, false, true);
    }
  } catch (error) {
    addMessage("⚠️ 파일 파싱 서버 연결 실패: 파이썬 백엔드가 켜져 있는지 확인하세요.", false, true);
  } finally {
    chatInput.disabled = false;
    chatInput.focus();
    fileUploadInput.value = ""; // 동일 파일 다시 업로드 가능하도록 초기화
  }
}

fileUploadInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) {
    await processFile(file);
  }
});

// --- 질문 입력창 드래그 앤 드롭 이벤트 바인딩 ---
chatInput.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  chatInput.classList.add('border-indigo-500', 'ring-2', 'ring-indigo-100');
});

chatInput.addEventListener('dragleave', (e) => {
  e.preventDefault();
  e.stopPropagation();
  chatInput.classList.remove('border-indigo-500', 'ring-2', 'ring-indigo-100');
});

chatInput.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  chatInput.classList.remove('border-indigo-500', 'ring-2', 'ring-indigo-100');

  const files = e.dataTransfer.files;
  if (files && files.length > 0) {
    for (let i = 0; i < files.length && attachedFiles.length < 2; i++) {
      await processFile(files[i]);
    }
  }
});

// --- Server Heartbeat Logic ---
const serverStatusText = document.getElementById('server-status-text');
const serverStatusDot = document.getElementById('server-status-dot');

function checkServerStatus() {
  fetch(`${BASE_URL}/health`)
    .then(res => {
      if (res.ok) {
        serverStatusText.innerText = 'Online';
        serverStatusText.className = 'text-[10px] text-emerald-200 transition-colors font-bold';
        serverStatusDot.className = 'w-2 h-2 bg-emerald-400 rounded-full animate-pulse shadow-[0_0_5px_#34d399] transition-colors';
        serverStatusDot.title = 'Online';
      } else {
        throw new Error('Server not ok');
      }
    })
    .catch(err => {
      serverStatusText.innerText = 'Offline';
      serverStatusText.className = 'text-[10px] text-rose-300 transition-colors font-bold';
      serverStatusDot.className = 'w-2 h-2 bg-rose-500 rounded-full shadow-[0_0_3px_#f43f5e] transition-colors';
      serverStatusDot.title = 'Offline';
    });
}

checkServerStatus();
setInterval(checkServerStatus, 3000);


document.addEventListener('click', function(e) {
  const btnTable = e.target.closest('.btn-download-excel');
  if (btnTable) {
    const tableId = btnTable.getAttribute('data-table-id');
    const table = document.getElementById(tableId);
    if (!table) return;
    
    let csvContent = "";
    const rows = table.querySelectorAll('tr');
    
    rows.forEach(row => {
      const cols = row.querySelectorAll('th, td');
      const rowData = [];
      cols.forEach(col => {
        let text = col.innerText.replace(/"/g, '""');
        rowData.push(`"${text}"`);
      });
      csvContent += rowData.join(',') + "\n";
    });
    
    downloadCsv(csvContent, "추출데이터");
    return;
  }

  const btnFull = e.target.closest('.btn-download-full-excel');
  if (btnFull) {
    const logId = btnFull.getAttribute('data-log-id');
    const fullData = window.sqlFullDataCache ? window.sqlFullDataCache[logId] : null;
    
    if (!fullData || fullData.length === 0) {
      alert("원본 데이터를 찾을 수 없습니다.");
      return;
    }
    
    let csvContent = "";
    const headers = Object.keys(fullData[0]);
    csvContent += headers.map(h => `"${h.replace(/"/g, '""')}"`).join(',') + "\n";
    
    fullData.forEach(row => {
      const rowData = headers.map(h => {
        let val = row[h];
        if (val === null || val === undefined) val = "";
        return `"${String(val).replace(/"/g, '""')}"`;
      });
      csvContent += rowData.join(',') + "\n";
    });
    
    downloadCsv(csvContent, "원본전체데이터");
    return;
  }
});

function downloadCsv(csvContent, prefix) {
  const now = new Date();
  const dateStr = now.getFullYear().toString() + 
                  (now.getMonth() + 1).toString().padStart(2, '0') + 
                  now.getDate().toString().padStart(2, '0') + '_' +
                  now.getHours().toString().padStart(2, '0') +
                  now.getMinutes().toString().padStart(2, '0') +
                  now.getSeconds().toString().padStart(2, '0');
                  
  const filename = `대동대챗봇_${prefix}_${dateStr}.csv`;
  
  const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
  
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
