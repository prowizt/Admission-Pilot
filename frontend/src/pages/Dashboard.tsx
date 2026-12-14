import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Plus, Database, FileText, Lock, Globe, Search, Eye, X, ShieldHalf, ChevronLeft, ChevronRight, ListChecks, Calculator, BookOpen, MessageCircleQuestionMark } from 'lucide-react';
import KnowledgeModal from '@/components/modals/KnowledgeModal';
import ValueDictionaryPanel from '@/components/ValueDictionaryPanel';
import MetricCatalogPanel from '@/components/MetricCatalogPanel';
import FaqPanel from '@/components/FaqPanel';
import HelpDrawer from '@/components/HelpDrawer';
import AdmissionYearSelector from '@/components/AdmissionYearSelector';
import CustomSwal from '@/utils/CustomSwal';
import { categoryLabel, categoryBadge, isBaseCategory, KNOWLEDGE_CATEGORIES, OTHER_CATEGORY_FILTER, KNOWLEDGE_SCOPES } from '@/utils/knowledgeCategories';

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState('documents');
  const [helpOpen, setHelpOpen] = useState(false); // [화면 설명서] 현재 탭의 도움말
  // [토큰 수] 문서: 참고 문서로 뽑히면 AI 입력에 들어가는 토큰 / 테이블: 매 질문 들어가는 스키마 설명 토큰 (목록과 따로 불러옴)
  const [tokenCounts, setTokenCounts] = useState<{ documents: Record<string, number>; tables: Record<string, number> } | null>(null);
  const loadTokenCounts = async () => {
    try {
      const res = await axios.get('/api/catalog/token-counts');
      setTokenCounts({ documents: res.data.documents || {}, tables: res.data.tables || {} });
    } catch { /* 보조 정보라 실패해도 목록은 그대로 */ }
  };
  const tokenBadge = (n: number | undefined, large: number, note = '') => {
    if (n === undefined) return <span className="text-[11px] text-slate-300">{tokenCounts ? '-' : '계산 중'}</span>;
    const cls = n >= large ? 'bg-red-50 text-red-600 font-bold' : n >= large / 2 ? 'bg-amber-50 text-amber-700 font-bold' : 'text-slate-500';
    return <span className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${cls}`} title={note}>{n.toLocaleString()}</span>;
  };
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<any>(null);
  
  // 상태 관리 (검색, 다중 필터, 데이터)
  const [searchQuery, setSearchQuery] = useState('');
  const [docFilter, setDocFilter] = useState('all'); 
  const [tableFilter, setTableFilter] = useState('all'); 
  const [publicFilter, setPublicFilter] = useState('all');
  const [knowledgeFilter, setKnowledgeFilter] = useState('all');
  const [scopeFilter, setScopeFilter] = useState('all_scopes'); // 사전지식 적용 대상 필터

  const [documents, setDocuments] = useState<any[]>([]);
  const [tables, setTables] = useState<any[]>([]);
  const [supplementalList, setSupplementalList] = useState<any[]>([]);
  const [, setIsLoading] = useState(false);

  // [NEW] 페이지네이션 상태
  const [docPage, setDocPage] = useState(1);
  const [tablePage, setTablePage] = useState(1);
  const [knowledgePage, setKnowledgePage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // 검색/필터 변경 시 페이지를 1로 리셋
  useEffect(() => { setDocPage(1); }, [searchQuery, docFilter, publicFilter]);
  useEffect(() => { setTablePage(1); }, [searchQuery, tableFilter, publicFilter]);
  useEffect(() => { setKnowledgePage(1); }, [searchQuery, knowledgeFilter, scopeFilter]);

  // 뷰어 상태 관리
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState('');
  const [previewTitle, setPreviewTitle] = useState('');

  const handlePreview = async (doc_type: string, doc_id: string, title: string) => {
    try {
      const res = await axios.get(`/api/documents/${doc_type}/${doc_id}`);
      if (res.data.status === 'success') {
        setPreviewContent(res.data.content);
        setPreviewTitle(title);
        setPreviewOpen(true);
      }
    } catch (error) {
      CustomSwal.fire({ icon: 'error', title: '오류', text: '본문을 불러오지 못했습니다.' });
    }
  };

  // 백엔드 API에서 카탈로그 목록 Fetch
  const fetchCatalogs = async () => {
    try {
      setIsLoading(true);
      if (activeTab === 'documents' || activeTab === 'tables') loadTokenCounts();
      if (activeTab === 'documents') {
        const res = await axios.get('/api/catalog/documents');
        if (res.data.status === 'success') setDocuments(res.data.data);
      } else if (activeTab === 'knowledge') {
        const res = await axios.get('/api/catalog/supplemental-knowledge');
        if (res.data.status === 'success') setSupplementalList(res.data.data);
      } else if (activeTab === 'tables') {
        const res = await axios.get('/api/catalog/tables');
        if (res.data.status === 'success') setTables(res.data.data);
      }
    } catch (error) {
      console.error("데이터 목록 로딩 오류:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleActive = async (e: any, item: any, type: string) => {
    e.stopPropagation();
    try {
      if (type === 'documents') {
        const payload = new FormData();
        payload.append('doc_type', item.doc_type);
        payload.append('year', item.year);
        payload.append('title', item.title);
        payload.append('is_public', item.is_public);
        payload.append('description', item.description || '');
        payload.append('is_active', item.is_active === 'Y' ? 'N' : 'Y');
        await axios.put(`/api/documents/${item.doc_id}`, payload);
      } else if (type === 'tables') {
        const payload = new FormData();
        payload.append('table_name_kr', item.table_name_kr || '');
        payload.append('description', item.description || '');
        payload.append('is_active', item.is_active === 'Y' ? 'N' : 'Y');
        await axios.put(`/api/tables/${item.table_name}`, payload);
      } else if (type === 'knowledge') {
        const payload = {
          category: item.category,
          content: item.content,
          author: item.author || 'staff',
          is_active: item.is_active === 'Y' ? 'N' : 'Y',
          target_scope: item.target_scope || 'staff' // 활성 토글 시 적용 대상이 교직원 전용으로 초기화되지 않도록 유지
        };
        await axios.put(`/api/catalog/supplemental-knowledge/${item.id}`, payload);
      }
      fetchCatalogs();
    } catch (error: any) {
      CustomSwal.fire({ icon: 'error', title: '변경 실패', text: error.message });
    }
  };

  // 목록 번호 (게시판식: 최신/맨 위 항목이 가장 큰 번호, 페이지가 바뀌어도 이어짐)
  const rowNo = (total: number, page: number, idx: number) => total - ((page - 1) * ITEMS_PER_PAGE + idx);

  // 사전지식 적용 대상 표시 배지 (NULL = 교직원 전용)
  const renderScopeBadge = (item: any) => {
    const s = KNOWLEDGE_SCOPES.find(x => x.value === (item.target_scope || 'staff')) || KNOWLEDGE_SCOPES[0];
    return <span className={`text-[10px] px-2 py-1 rounded font-bold whitespace-nowrap ${s.badge}`}>{s.label}</span>;
  };

  useEffect(() => {
    fetchCatalogs();
  }, [activeTab]);

  // 필터링 및 검색 로직 적용 (안전한 문자열 처리 및 다중 필터 반영)
  const filteredDocuments = documents.filter(doc => {
    const safeTitle = doc.title || '';
    const safeFilename = doc.filename || '';
    const matchSearch = safeTitle.toLowerCase().includes(searchQuery.toLowerCase()) || 
                        safeFilename.toLowerCase().includes(searchQuery.toLowerCase());
    const matchType = docFilter === 'all' || doc.doc_type === docFilter;
    const matchPublic = publicFilter === 'all' || doc.is_public === publicFilter;
    return matchSearch && matchType && matchPublic;
  }).sort((a, b) => {
    // 최근 수정한 문서가 맨 위 (수정일 'YYYY-MM-DD HH:MI' 문자열 비교, 없으면 등록일) — 2026-12-11
    const dateA = a.updated_at || a.uploaded_at || '';
    const dateB = b.updated_at || b.uploaded_at || '';
    return dateB.localeCompare(dateA);
  });

  const filteredTables = tables.filter(table => {
    const safeName = table.table_name || '';
    const safeKr = table.table_name_kr || '';
    const matchSearch = safeName.toLowerCase().includes(searchQuery.toLowerCase()) || safeKr.toLowerCase().includes(searchQuery.toLowerCase());
    const matchType = tableFilter === 'all' || table.db_source === tableFilter;
    const matchPublic = publicFilter === 'all' || table.is_public === publicFilter;
    return matchSearch && matchType && matchPublic;
  });

  const filteredSupplemental = supplementalList.filter(item => {
    const safeContent = item.content || '';
    const safeCategory = item.category || '';
    const safeAuthor = item.author || '';
    const matchSearch = safeContent.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        safeCategory.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        safeAuthor.toLowerCase().includes(searchQuery.toLowerCase());
    const matchCategory = knowledgeFilter === 'all'
      || (knowledgeFilter === OTHER_CATEGORY_FILTER ? !isBaseCategory(item.category) : item.category === knowledgeFilter);
    const matchScope = scopeFilter === 'all_scopes' || (item.target_scope || 'staff') === scopeFilter;
    return matchSearch && matchCategory && matchScope;
  }).sort((a, b) => b.id - a.id);

  // [NEW] 페이지네이션 계산
  const docTotalPages = Math.ceil(filteredDocuments.length / ITEMS_PER_PAGE) || 1;
  const paginatedDocuments = filteredDocuments.slice((docPage - 1) * ITEMS_PER_PAGE, docPage * ITEMS_PER_PAGE);

  const tableTotalPages = Math.ceil(filteredTables.length / ITEMS_PER_PAGE) || 1;
  const paginatedTables = filteredTables.slice((tablePage - 1) * ITEMS_PER_PAGE, tablePage * ITEMS_PER_PAGE);

  const knowledgeTotalPages = Math.ceil(filteredSupplemental.length / ITEMS_PER_PAGE) || 1;
  const paginatedSupplemental = filteredSupplemental.slice((knowledgePage - 1) * ITEMS_PER_PAGE, knowledgePage * ITEMS_PER_PAGE);

  // [NEW] 공통 페이지네이션 렌더링 함수
  const renderPagination = (currentPage: number, totalPages: number, setPageFn: (page: number) => void, totalItems: number) => {
    const startIdx = totalItems === 0 ? 0 : (currentPage - 1) * ITEMS_PER_PAGE + 1;
    const endIdx = Math.min(currentPage * ITEMS_PER_PAGE, totalItems);

    return (
      <div className="flex flex-col sm:flex-row justify-between items-center my-3 gap-3 min-w-0 px-2">
        <div className="text-[11px] md:text-xs text-gray-500 font-bold">
          총 {totalItems}건 중 {startIdx} - {endIdx}건 표시
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setPageFn(Math.max(1, currentPage - 1))} disabled={currentPage === 1} className="w-7 h-7 flex items-center justify-center rounded-md border border-gray-300 text-gray-500 disabled:opacity-30 hover:bg-gray-50 transition-colors">
            <ChevronLeft size={16} />
          </button>
          <div className="flex gap-1 min-w-0">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
              <button key={pageNum} onClick={() => setPageFn(pageNum)} className={`w-7 h-7 rounded-md text-xs font-bold transition-all ${currentPage === pageNum ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-600 hover:bg-indigo-50 border border-transparent'}`}>
                {pageNum}
              </button>
            ))}
          </div>
          <button onClick={() => setPageFn(Math.min(totalPages, currentPage + 1))} disabled={currentPage === totalPages} className="w-7 h-7 flex items-center justify-center rounded-md border border-gray-300 text-gray-500 disabled:opacity-30 hover:bg-gray-50 transition-colors">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col min-w-0 pb-24 md:pb-6 overflow-y-auto bg-slate-50/50 p-1 md:p-6">
      
      {/* 1. Header & Tabs */}
      <div className="bg-gradient-to-br from-indigo-900 via-indigo-800 to-purple-900 rounded-t-xl shadow-md pt-3 px-3 md:pt-4 md:px-6 shrink-0 min-w-0 flex flex-col relative overflow-hidden text-white">
        <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
          <Database size={120} />
        </div>

        <div className="relative z-10 flex justify-between items-center mb-4 min-w-0">
          <div className="min-w-0 flex items-center gap-3">
            <div className="bg-white/10 p-2 rounded-lg backdrop-blur-sm border border-white/10">
              <Database className="text-amber-400" size={20} />
            </div>
            <h1 className="text-lg md:text-xl font-extrabold text-white tracking-tight flex items-center gap-2">
              지식 카탈로그 관리
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
          <AdmissionYearSelector />
          <button
            onClick={() => setHelpOpen(true)}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white/10 border border-white/20 hover:bg-white/20 transition-colors"
            title="현재 탭 화면의 설명서 보기"
          >
            <BookOpen size={14} className="text-amber-300" /> 도움말
          </button>
          </div>
        </div>
        <HelpDrawer tab={activeTab} open={helpOpen} onClose={() => setHelpOpen(false)} />

        {/* Custom Tab Menu */}
        <div className="relative z-10 flex gap-1 overflow-x-auto min-w-0 mt-2">
          <button
            onClick={() => { setActiveTab('documents'); setSearchQuery(''); }}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'documents' ? 'bg-slate-50 text-indigo-900 font-bold' : 'bg-indigo-800/50 text-indigo-200 hover:bg-indigo-800 hover:text-white'
            }`}
          >
            <FileText size={16} className="shrink-0" /> 
            <span>
              <span className="inline md:hidden">비정형</span>
              <span className="hidden md:inline">비정형 문서</span>
            </span>
          </button>
          <button
            onClick={() => { setActiveTab('tables'); setSearchQuery(''); }}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'tables' ? 'bg-slate-50 text-indigo-900 font-bold' : 'bg-indigo-800/50 text-indigo-200 hover:bg-indigo-800 hover:text-white'
            }`}
          >
            <Database size={16} className="shrink-0" /> 
            <span>
              <span className="inline md:hidden">정형</span>
              <span className="hidden md:inline">정형 데이터(DB)</span>
            </span>
          </button>
          <button
            onClick={() => { setActiveTab('knowledge'); setSearchQuery(''); }}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'knowledge' ? 'bg-slate-50 text-indigo-900 font-bold' : 'bg-indigo-800/50 text-indigo-200 hover:bg-indigo-800 hover:text-white'
            }`}
          >
            <ShieldHalf size={16} className="shrink-0" /> 
            <span>
              <span className="inline md:hidden">지식</span>
              <span className="hidden md:inline">사전지식 (핵심규칙 및 예외)</span>
            </span>
          </button>
          <button
            onClick={() => { setActiveTab('faq'); setSearchQuery(''); }}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'faq' ? 'bg-slate-50 text-indigo-900 font-bold' : 'bg-indigo-800/50 text-indigo-200 hover:bg-indigo-800 hover:text-white'
            }`}
          >
            <MessageCircleQuestionMark size={16} className="shrink-0" />
            <span>
              <span className="inline md:hidden">Q&A</span>
              <span className="hidden md:inline">입학처 Q&A</span>
            </span>
          </button>
          <button
            onClick={() => { setActiveTab('values'); setSearchQuery(''); }}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'values' ? 'bg-slate-50 text-indigo-900 font-bold' : 'bg-indigo-800/50 text-indigo-200 hover:bg-indigo-800 hover:text-white'
            }`}
          >
            <ListChecks size={16} className="shrink-0" />
            <span>
              <span className="inline md:hidden">실제값</span>
              <span className="hidden md:inline">실제 값 현황</span>
            </span>
          </button>
          <button
            onClick={() => { setActiveTab('metrics'); setSearchQuery(''); }}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'metrics' ? 'bg-slate-50 text-indigo-900 font-bold' : 'bg-indigo-800/50 text-indigo-200 hover:bg-indigo-800 hover:text-white'
            }`}
          >
            <Calculator size={16} className="shrink-0" />
            <span>
              <span className="inline md:hidden">지표</span>
              <span className="hidden md:inline">지표 사전</span>
            </span>
          </button>
        </div>
      </div>

      {/* 2. Main Content Area */}
      <div className="flex-1 py-6 min-w-0">
        <div className="space-y-4 animate-in fade-in duration-300 min-w-0">
          
          {/* TAB 4: 실제 값 현황 (자체 필터·검색 사용) */}
          {activeTab === 'values' && <ValueDictionaryPanel />}
          {/* TAB 5: 지표 사전 (자체 편집 화면) */}
          {activeTab === 'metrics' && <MetricCatalogPanel />}
          {/* TAB 6: 입학처 Q&A (자체 편집 화면) */}
          {activeTab === 'faq' && <FaqPanel />}

          {/* 3. Control Bar (Filters, Search, Add Button) */}
          <div className={activeTab === 'values' || activeTab === 'metrics' || activeTab === 'faq' ? 'hidden' : ''}>
          <div className="bg-white p-3 md:p-4 rounded-xl shadow-sm border border-gray-200 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 min-w-0">
            {/* Left: Filters */}
            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto min-w-0">
              {/* Type Filter Buttons */}
              <div className="flex bg-slate-100 p-1 rounded-lg shrink-0 overflow-x-auto custom-scrollbar">
                {activeTab === 'documents' ? (
                  <>
                    <button onClick={() => setDocFilter('all')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${docFilter === 'all' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>전체</button>
                    <button onClick={() => setDocFilter('rule')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${docFilter === 'rule' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Rule (규정)</button>
                    <button onClick={() => setDocFilter('reference')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${docFilter === 'reference' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Ref (양식)</button>
                  </>
                ) : activeTab === 'knowledge' ? (
                  <>
                    <button onClick={() => setKnowledgeFilter('all')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${knowledgeFilter === 'all' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>전체</button>
                    {KNOWLEDGE_CATEGORIES.map(c => c.value).map(cat => (
                      <button key={cat} onClick={() => setKnowledgeFilter(cat)} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${knowledgeFilter === cat ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{categoryLabel(cat)}</button>
                    ))}
                    {/* 목록에 없는 분류(예전 분류·채팅 등록)는 버튼을 늘리지 않고 '그 외' 하나로 모음 */}
                    {supplementalList.some(k => !isBaseCategory(k.category)) && (
                      <button onClick={() => setKnowledgeFilter(OTHER_CATEGORY_FILTER)} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${knowledgeFilter === OTHER_CATEGORY_FILTER ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>그 외</button>
                    )}
                  </>
                ) : (
                  <>
                    <button onClick={() => setTableFilter('all')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${tableFilter === 'all' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>전체</button>
                    <button onClick={() => setTableFilter('INTERNAL')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${tableFilter === 'INTERNAL' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>내부 (엑셀)</button>
                    <button onClick={() => setTableFilter('EXTERNAL')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${tableFilter === 'EXTERNAL' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>종합학사</button>
                  </>
                )}
              </div>
              
              {/* Scope Filter Buttons (사전지식 적용 대상) */}
              {activeTab === 'knowledge' && (
                <div className="flex bg-slate-100 p-1 rounded-lg shrink-0 overflow-x-auto custom-scrollbar">
                  <button onClick={() => setScopeFilter('all_scopes')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${scopeFilter === 'all_scopes' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>모든 대상</button>
                  {KNOWLEDGE_SCOPES.map(s => (
                    <button key={s.value} onClick={() => setScopeFilter(s.value)} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${scopeFilter === s.value ? `bg-white shadow-sm ${s.text}` : 'text-slate-500 hover:text-slate-700'}`}>{s.label}</button>
                  ))}
                </div>
              )}

              {/* Public/Private Filter Buttons */}
              {activeTab !== 'knowledge' && (
                <div className="flex bg-slate-100 p-1 rounded-lg shrink-0 overflow-x-auto custom-scrollbar">
                  <button onClick={() => setPublicFilter('all')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap ${publicFilter === 'all' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>모든 권한</button>
                  <button onClick={() => setPublicFilter('Y')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap flex items-center gap-1 ${publicFilter === 'Y' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}><Globe size={12}/> {activeTab === 'documents' ? '대외공개' : '전체공개'}</button>
                  {activeTab === 'tables' && (
                    <button onClick={() => setPublicFilter('P')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap flex items-center gap-1 ${publicFilter === 'P' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}><ShieldHalf size={12}/> 부분공개</button>
                  )}
                  <button onClick={() => setPublicFilter('N')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all whitespace-nowrap flex items-center gap-1 ${publicFilter === 'N' ? 'bg-white text-red-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}><Lock size={12}/> 직원전용</button>
                </div>
              )}
            </div>
            
            {/* Right: Search Bar & Add Button */}
            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto shrink-0 items-center min-w-0">
              <div className="relative w-full sm:w-64 shrink-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder={
                    activeTab === 'documents' 
                      ? "제목, 파일명 검색..." 
                      : activeTab === 'knowledge' 
                        ? "내용, 분류, 등록자 검색..." 
                        : "테이블 한글명, 영문명 검색..."
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 outline-none transition-all"
                />
              </div>
              <button
                onClick={() => { setSelectedDoc(null); setIsModalOpen(true); }}
                className="w-full sm:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-md transition transform hover:-translate-y-0.5 flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <Plus size={14} /> 신규 지식 등록
              </button>
            </div>
          </div>
          </div>

          {/* TAB 1: Documents List */}
          {activeTab === 'documents' && (
            <>
              {/* PC Desktop View */}
              <div className="hidden md:block bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden min-w-0">
                <div className="overflow-x-auto min-w-0">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300">
                        <th className="px-3 py-3 text-[12px] font-extrabold text-slate-700 w-14 text-center">No.</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700 w-28 text-center">권한</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700 w-20 text-center">유형</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-20 text-center">연도</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700">문서 제목</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-24 text-center" title="참고 문서로 뽑히면 AI 입력에 들어가는 토큰 수 (Claude 기준)">토큰</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-28 text-center" title="제목·설명·연도·권한·파일을 마지막으로 고친 날 (활성 켜고 끄기는 제외). 마우스를 올리면 등록일">수정일</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-20 text-center">활성</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedDocuments.length === 0 ? (
                        <tr><td colSpan={8} className="py-12 text-center text-slate-400 font-medium">조건에 맞는 문서가 없습니다.</td></tr>
                      ) : (
                        paginatedDocuments.map((doc, idx) => (
                          <tr key={doc.doc_id} onClick={() => { setSelectedDoc(doc); setIsModalOpen(true); }} className="border-b border-gray-100 hover:bg-indigo-50/30 transition-colors cursor-pointer group">
                            <td className="px-3 py-2 text-center text-[12px] font-mono font-bold text-slate-500 whitespace-nowrap">
                              {rowNo(filteredDocuments.length, docPage, idx)}
                            </td>
                            <td className="px-4 py-2 text-center whitespace-nowrap">
                              {doc.is_public === 'Y' ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded whitespace-nowrap"><Globe size={12}/> 대외공개</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 bg-red-50 px-2 py-1 rounded whitespace-nowrap"><Lock size={12}/> 직원전용</span>
                              )}
                            </td>
                            <td className="px-4 py-2 min-w-0 text-center whitespace-nowrap">
                              <span className={`text-[10px] px-2 py-1 rounded font-bold inline-block ${(doc.doc_type || '').toLowerCase() === 'rule' ? 'bg-blue-50 text-blue-600' : 'bg-purple-50 text-purple-600'}`}>
                                {(doc.doc_type || 'UNKNOWN').toUpperCase()}
                              </span>
                            </td>
                            <td className="px-4 py-2 min-w-0 text-center whitespace-nowrap">
                              <span className="text-xs font-bold text-gray-500">{doc.year}</span>
                            </td>
                            <td className="px-4 py-2 min-w-0 w-full max-w-0">
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-gray-800 truncate" title={doc.title}>{doc.title || '제목 없음'}</span>
                                  <button onClick={(e) => { e.stopPropagation(); handlePreview(doc.doc_type, doc.doc_id, doc.title); }} className="px-2 py-0.5 bg-indigo-50 text-indigo-600 rounded text-[10px] font-bold hover:bg-indigo-100 flex items-center gap-1 whitespace-nowrap shrink-0">
                                    <Eye size={10} /> 본문
                                  </button>
                                </div>
                                {/* 제목 밑 한 줄: AI 힌트 설명 (없으면 파일명). 전체 내용은 마우스를 올리면 보임 */}
                                <span className={`text-xs truncate ${doc.description ? 'text-gray-500' : 'text-gray-400'}`}
                                      title={[doc.description, doc.filename].filter(Boolean).join('\n\n파일: ')}>
                                  {doc.description || doc.filename}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-2 text-center whitespace-nowrap">
                              {tokenBadge(tokenCounts?.documents[doc.filename], 20000, '참고 문서로 뽑히면 AI 입력에 들어가는 토큰 수')}
                            </td>
                            <td className="px-4 py-2 min-w-0 text-center whitespace-nowrap">
                              <span className="text-[11px] font-medium text-gray-500" title={`등록일 ${doc.uploaded_at || '-'}`}>{(doc.updated_at || doc.uploaded_at)?.substring(0, 10)}</span>
                            </td>
                            <td className="px-4 py-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <button 
                                onClick={(e) => handleToggleActive(e, doc, 'documents')}
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${doc.is_active === 'Y' ? 'bg-indigo-600' : 'bg-gray-300'}`}
                              >
                                <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${doc.is_active === 'Y' ? 'translate-x-4' : 'translate-x-1'}`} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredDocuments.length > 0 && (
                      <tfoot className="bg-slate-100 border-t border-slate-300">
                        <tr>
                          <td colSpan={8} className="py-1 px-4">
                            {renderPagination(docPage, docTotalPages, setDocPage, filteredDocuments.length)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              {/* Mobile View */}
              <div className="md:hidden bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden min-w-0 divide-y divide-gray-100">
                {filteredDocuments.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 font-medium text-sm">조건에 맞는 문서가 없습니다.</div>
                ) : (
                  filteredDocuments.map((doc, idx) => (
                    <div key={doc.doc_id} onClick={() => { setSelectedDoc(doc); setIsModalOpen(true); }} className="px-3 py-2 hover:bg-indigo-50/50 active:bg-indigo-50 transition-colors cursor-pointer flex flex-col gap-1.5 min-w-0">
                      <div className="flex justify-between items-start min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 pr-2">
                          <span className="text-[11px] font-mono font-bold text-slate-500 shrink-0">{filteredDocuments.length - idx}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${(doc.doc_type || '').toLowerCase() === 'rule' ? 'bg-blue-50 text-blue-600' : 'bg-purple-50 text-purple-600'}`}>
                            {(doc.doc_type || 'UNKNOWN').toUpperCase()}
                          </span>
                          <span className={`font-bold text-[13px] truncate ${doc.is_public === 'Y' ? 'text-emerald-700' : 'text-gray-800'}`}>{doc.title}</span>
                        </div>
                      </div>
                      <div className="text-[11px] text-gray-500 truncate mt-0.5">{doc.description}</div>
                      <div className="flex items-center justify-between text-[11px] text-gray-400 min-w-0 mt-1 pt-1 border-t border-gray-50">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="font-bold">[{doc.year}]</span>
                          <span className="truncate">{doc.filename}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {tokenCounts?.documents[doc.filename] !== undefined && <span className="font-mono">{tokenCounts.documents[doc.filename].toLocaleString()}토큰</span>}
                          <span title={`등록일 ${doc.uploaded_at || '-'}`}>수정 {(doc.updated_at || doc.uploaded_at)?.substring(0, 10)}</span>
                          <span className="font-bold">{doc.is_public === 'Y' ? '🟢 공개' : '🔴 보안'}</span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="md:hidden">
                {filteredDocuments.length > 0 && renderPagination(docPage, docTotalPages, setDocPage, filteredDocuments.length)}
              </div>
            </>
          )}

          {/* TAB 2: Tables List */}
          {activeTab === 'tables' && (
            <>
              {/* PC Desktop View */}
              <div className="hidden md:block bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden min-w-0">
                <div className="overflow-x-auto min-w-0">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300">
                        <th className="px-3 py-2 text-[12px] font-extrabold text-slate-700 w-14 text-center">No.</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-28 text-center">권한</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-24">출처</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-1/3">데이터명 (View/Table 명)</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700">AI 참조 설명 (Hint)</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-24 text-center" title="매 질문 AI 에게 주는 스키마 설명(열·힌트·실제 값 목록) 토큰 수. 비활성 테이블은 0">토큰</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-28 text-center">연동일</th>
                        <th className="px-4 py-2 text-[12px] font-extrabold text-slate-700 w-20 text-center">활성</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedTables.length === 0 ? (
                        <tr><td colSpan={8} className="py-12 text-center text-slate-400 font-medium">조건에 맞는 데이터 뷰가 없습니다.</td></tr>
                      ) : (
                        paginatedTables.map((table, idx) => (
                          <tr key={table.table_name} onClick={() => { setSelectedDoc(table); setIsModalOpen(true); }} className="border-b border-gray-100 hover:bg-indigo-50/30 transition-colors cursor-pointer group">
                            <td className="px-3 py-2 text-center text-[12px] font-mono font-bold text-slate-500 whitespace-nowrap">
                              {rowNo(filteredTables.length, tablePage, idx)}
                            </td>
                            <td className="px-4 py-2 text-center whitespace-nowrap">
                              {table.is_public === 'Y' && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded whitespace-nowrap"><Globe size={12}/> 전체공개</span>}
                              {table.is_public === 'P' && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded whitespace-nowrap"><ShieldHalf size={12}/> 부분공개</span>}
                              {table.is_public === 'N' && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 bg-red-50 px-2 py-1 rounded whitespace-nowrap"><Lock size={12}/> 직원전용</span>}
                            </td>
                            <td className="px-4 py-2 min-w-0 text-center">
                              <span className={`text-[10px] px-2 py-1 rounded font-bold inline-block whitespace-nowrap ${table.db_source === 'INTERNAL' ? 'bg-orange-50 text-orange-600' : 'bg-teal-50 text-teal-600'}`}>
                                {table.db_source === 'INTERNAL' ? '내부(엑셀)' : '종합학사'}
                              </span>
                            </td>
                            <td className="px-4 py-2 min-w-0">
                              <div className={`font-bold text-[13px] truncate ${table.is_public === 'Y' ? 'text-emerald-700' : 'text-gray-800'}`}>{table.table_name_kr}</div>
                              <div className="text-[11px] text-gray-400 truncate mt-0.5">{table.table_name}</div>
                            </td>
                            <td className="px-4 py-2 min-w-0">
                              <p className="text-[11px] text-gray-500 truncate max-w-sm" title={table.description}>{table.description}</p>
                            </td>
                            <td className="px-4 py-2 text-center whitespace-nowrap">
                              {table.is_active === 'N'
                                ? <span className="text-[11px] text-slate-300" title="비활성 테이블은 AI 에게 주지 않음">0</span>
                                : tokenBadge(tokenCounts?.tables[table.table_name], 5000, '매 질문 AI 에게 주는 스키마 설명 토큰 수')}
                            </td>
                            <td className="px-4 py-2 text-center text-[11px] text-gray-500 font-mono whitespace-nowrap">
                              {table.created_at}
                            </td>
                            <td className="px-4 py-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <button 
                                onClick={(e) => handleToggleActive(e, table, 'tables')}
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${table.is_active === 'Y' ? 'bg-indigo-600' : 'bg-gray-300'}`}
                              >
                                <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${table.is_active === 'Y' ? 'translate-x-4' : 'translate-x-1'}`} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredTables.length > 0 && (
                      <tfoot className="bg-slate-100 border-t border-slate-300">
                        <tr>
                          <td colSpan={8} className="py-1 px-4">
                            {renderPagination(tablePage, tableTotalPages, setTablePage, filteredTables.length)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              {/* Mobile View */}
              <div className="md:hidden bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden min-w-0 divide-y divide-gray-100">
                {filteredTables.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 font-medium text-sm">조건에 맞는 데이터 뷰가 없습니다.</div>
                ) : (
                  filteredTables.map((table, idx) => (
                    <div key={table.table_name} onClick={() => { setSelectedDoc(table); setIsModalOpen(true); }} className="px-3 py-2 hover:bg-indigo-50/50 active:bg-indigo-50 transition-colors cursor-pointer flex flex-col gap-1.5 min-w-0">
                      <div className="flex justify-between items-start min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 pr-2">
                          <span className="text-[11px] font-mono font-bold text-slate-500 shrink-0">{filteredTables.length - idx}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${table.db_source === 'INTERNAL' ? 'bg-orange-50 text-orange-600' : 'bg-teal-50 text-teal-600'}`}>
                            {table.db_source === 'INTERNAL' ? '엑셀' : '종합학사'}
                          </span>
                          <span className={`font-bold text-[13px] truncate ${table.is_public === 'Y' ? 'text-emerald-700' : 'text-gray-800'}`}>{table.table_name_kr}</span>
                        </div>
                      </div>
                      <div className="text-[11px] text-gray-500 truncate mt-0.5">{table.description}</div>
                      <div className="flex items-center justify-between text-[11px] text-gray-400 min-w-0 mt-1 pt-1 border-t border-gray-50">
                        <div className="truncate font-mono">{table.table_name}{table.is_active !== 'N' && tokenCounts?.tables[table.table_name] !== undefined ? ` · ${tokenCounts.tables[table.table_name].toLocaleString()}토큰` : ''}</div>
                        <span className="shrink-0 font-bold">
                          {table.is_public === 'Y' && '🟢 전체공개'}
                          {table.is_public === 'P' && '🔵 부분공개'}
                          {table.is_public === 'N' && '🔴 직원전용'}
                        </span>
                      </div>  
                    </div>
                  ))
                )}
              </div>
              <div className="md:hidden">
                {filteredTables.length > 0 && renderPagination(tablePage, tableTotalPages, setTablePage, filteredTables.length)}
              </div>
            </>
          )}

          {/* TAB 3: Knowledge (Supplemental Knowledge) List */}
          {activeTab === 'knowledge' && (
            <>
              {/* PC Desktop View */}
              <div className="hidden md:block bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden min-w-0">
                <div className="overflow-x-auto min-w-0">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-300">
                        <th className="px-3 py-3 text-[12px] font-extrabold text-slate-700 w-14 text-center">No.</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700 w-28 text-center">분류</th>
                        <th className="px-3 py-3 text-[12px] font-extrabold text-slate-700 w-24 text-center">적용 대상</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700">보완 지식 내용</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700 w-28 text-center">등록자</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700 w-28 text-center">등록일</th>
                        <th className="px-4 py-3 text-[12px] font-extrabold text-slate-700 w-20 text-center">활성</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedSupplemental.length === 0 ? (
                        <tr><td colSpan={7} className="py-12 text-center text-slate-400 font-medium">등록된 사전지식이 없습니다.</td></tr>
                      ) : (
                        paginatedSupplemental.map(item => (
                          <tr key={item.id} onClick={() => { setSelectedDoc(item); setIsModalOpen(true); }} className="border-b border-gray-100 hover:bg-indigo-50/30 transition-colors cursor-pointer group">
                            <td className="px-3 py-3 text-center text-[12px] font-mono font-bold text-slate-500 whitespace-nowrap">
                              #{item.id}
                            </td>
                            <td className="px-4 py-3 text-center whitespace-nowrap">
                              <span className={`text-[10px] px-2 py-1 rounded font-bold ${categoryBadge(item.category)}`}>
                                {categoryLabel(item.category)}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-center whitespace-nowrap">
                              {renderScopeBadge(item)}
                            </td>
                            <td className="px-4 py-4 min-w-0">
                              <div className="text-sm text-gray-700 whitespace-pre-wrap">{item.content}</div>
                            </td>
                            <td className="px-4 py-3 text-center text-sm font-semibold text-gray-600 whitespace-nowrap">
                              {item.author || '시스템'}
                            </td>
                            <td className="px-4 py-3 text-center text-[11px] text-gray-500 font-mono whitespace-nowrap">
                              {item.created_at || '-'}
                            </td>
                            <td className="px-4 py-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <button 
                                onClick={(e) => handleToggleActive(e, item, 'knowledge')}
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${item.is_active === 'Y' ? 'bg-indigo-600' : 'bg-gray-300'}`}
                              >
                                <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${item.is_active === 'Y' ? 'translate-x-4' : 'translate-x-1'}`} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredSupplemental.length > 0 && (
                      <tfoot className="bg-slate-100 border-t border-slate-300">
                        <tr>
                          <td colSpan={7} className="py-1 px-4">
                            {renderPagination(knowledgePage, knowledgeTotalPages, setKnowledgePage, filteredSupplemental.length)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              {/* Mobile View */}
              <div className="md:hidden bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden min-w-0 divide-y divide-gray-100">
                {filteredSupplemental.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 font-medium text-sm">등록된 사전지식이 없습니다.</div>
                ) : (
                  filteredSupplemental.map(item => (
                    <div key={item.id} onClick={() => { setSelectedDoc(item); setIsModalOpen(true); }} className="p-3 hover:bg-indigo-50/50 active:bg-indigo-50 transition-colors cursor-pointer flex flex-col gap-1.5 min-w-0">
                      <div className="flex justify-between items-start min-w-0">
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-mono font-bold text-slate-500">#{item.id}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${categoryBadge(item.category)}`}>
                            {categoryLabel(item.category)}
                          </span>
                        </span>
                        <span className="text-[11px] text-gray-400 font-mono">
                          {item.created_at ? new Date(item.created_at).toLocaleDateString('ko-KR') : ''}
                        </span>
                      </div>
                      <p className="text-xs text-gray-700 line-clamp-2 mt-0.5 leading-relaxed">{item.content}</p>
                      <div className="flex items-center justify-between text-[10px] text-gray-400 min-w-0 mt-1 pt-1 border-t border-gray-50">
                        <span>등록자: <span className="font-bold text-gray-600">{item.author || '시스템'}</span></span>
                        {renderScopeBadge(item)}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="md:hidden">
                {filteredSupplemental.length > 0 && renderPagination(knowledgePage, knowledgeTotalPages, setKnowledgePage, filteredSupplemental.length)}
              </div>
            </>
          )}

        </div>
      </div>

      <KnowledgeModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        activeTab={activeTab} 
        editData={selectedDoc}
        onSuccess={fetchCatalogs} 
      />

      {/* 미리보기 뷰어 팝업 */}
      {previewOpen && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-indigo-900 px-5 py-4 text-white flex justify-between items-center shrink-0">
              <h3 className="font-bold text-sm tracking-wide flex items-center gap-2">
                <FileText size={16}/> 본문 텍스트 추출 확인: {previewTitle}
              </h3>
              <button onClick={() => setPreviewOpen(false)} className="hover:bg-white/20 p-1.5 rounded-full transition-colors"><X size={18} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 font-mono leading-relaxed custom-scrollbar">
              {previewContent ? previewContent : "추출된 텍스트가 없습니다."}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
