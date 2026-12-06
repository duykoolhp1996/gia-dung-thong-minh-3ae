import { askAiResearch, fetchPosts, fetchZaloStatus, sendZaloMessage } from './api.js';
import { renderAnalytics } from './analytics.js';
import {
  adsBadgeHtml,
  escapeHtml,
  getTier,
  isRunningAds,
  parseNum,
  renderKpis,
  renderLeaderboard,
  renderPostsGrid,
  renderPostsTable,
  tierBadgeHtml,
} from './render.js';

const state = {
  allPosts: [],
  filtered: [],
  viewMode: 'table',
  page: 1,
  pageSize: 24,
  zalo: null,
  lastFocused: null,
};

const els = {
  subtitle: document.getElementById('dataset-subtitle'),
  enginePill: document.getElementById('engine-pill'),
  engineLabel: document.getElementById('engine-label'),
  zaloPill: document.getElementById('zalo-pill'),
  zaloLabel: document.getElementById('zalo-label'),
  kpiGrid: document.getElementById('kpi-grid'),
  postsContainer: document.getElementById('posts-container'),
  pagination: document.getElementById('pagination'),
  resultCount: document.getElementById('result-count'),
  search: document.getElementById('f-search'),
  pageFilter: document.getElementById('f-page'),
  prodFilter: document.getElementById('f-prod'),
  tierFilter: document.getElementById('f-tier'),
  adsFilter: document.getElementById('f-ads'),
  sortSelect: document.getElementById('f-sort'),
  resetBtn: document.getElementById('btn-reset-filters'),
  viewTableBtn: document.getElementById('view-table-btn'),
  viewGridBtn: document.getElementById('view-grid-btn'),
  leaderboard: document.getElementById('page-leaderboard'),
  aiLog: document.getElementById('ai-chat-log'),
  aiForm: document.getElementById('ai-chat-form'),
  aiInput: document.getElementById('ai-input'),
  aiSubmit: document.getElementById('ai-submit-btn'),
  zaloTarget: document.getElementById('zalo-target'),
  zaloMessage: document.getElementById('zalo-message'),
  zaloForm: document.getElementById('zalo-send-form'),
  zaloSendBtn: document.getElementById('zalo-send-btn'),
  zaloFillTop: document.getElementById('zalo-fill-top'),
  zaloDetails: document.getElementById('zalo-details'),
  modal: document.getElementById('post-modal'),
  modalTitle: document.getElementById('modal-title'),
  modalBody: document.getElementById('modal-body'),
  modalFoot: document.getElementById('modal-foot'),
  modalClose: document.getElementById('modal-close'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg, isError = false) {
  els.toast.textContent = msg;
  els.toast.className = isError ? 'toast is-error' : 'toast';
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3500);
}

// Accessible Tabs
const tabs = [...document.querySelectorAll('[role="tab"]')];
const panels = [...document.querySelectorAll('[role="tabpanel"]')];

function activateTab(tab) {
  tabs.forEach((t) => {
    const selected = t === tab;
    t.setAttribute('aria-selected', String(selected));
    t.tabIndex = selected ? 0 : -1;
  });
  panels.forEach((p) => {
    p.hidden = p.id !== tab.getAttribute('aria-controls');
  });
}

tabs.forEach((tab, idx) => {
  tab.addEventListener('click', () => activateTab(tab));
  tab.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = tabs[(idx + 1) % tabs.length];
      activateTab(next);
      next.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
      activateTab(prev);
      prev.focus();
    }
  });
});

function populateFilters(posts) {
  const pages = [...new Set(posts.map((p) => p.page).filter(Boolean))].sort();
  const prods = [...new Set(posts.map((p) => p.prod_cat).filter(Boolean))].sort();
  els.pageFilter.innerHTML = '<option value="">Tất cả Page</option>' +
    pages.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  els.prodFilter.innerHTML = '<option value="">Tất cả sản phẩm</option>' +
    prods.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
}

function applyFilters() {
  const q = els.search.value.trim().toLowerCase();
  const pg = els.pageFilter.value;
  const prod = els.prodFilter.value;
  const tier = els.tierFilter.value;
  const ads = els.adsFilter.value;
  const sort = els.sortSelect.value;

  const list = state.allPosts.filter((p) => {
    if (pg && p.page !== pg) return false;
    if (prod && p.prod_cat !== prod) return false;
    if (tier && getTier(p) !== tier) return false;
    if (ads === 'winning' && !p.is_winning_ad) return false;
    if (ads === 'ads' && !isRunningAds(p)) return false;
    if (ads === 'organic' && isRunningAds(p)) return false;
    if (q) {
      const hay = `${p.page} ${p.hook} ${p.caption} ${p.prod_cat} ${p.cont_cat}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    if (sort === 'ad_days_desc') return (b.ad_days || 0) - (a.ad_days || 0) || (b.score || 0) - (a.score || 0);
    if (sort === 'reactions_desc') return parseNum(b.reactions) - parseNum(a.reactions);
    if (sort === 'comments_desc') return parseNum(b.comments) - parseNum(a.comments);
    if (sort === 'shares_desc') return parseNum(b.shares) - parseNum(a.shares);
    if (sort === 'stt_asc') return parseNum(a.stt) - parseNum(b.stt);
    return (b.score || 0) - (a.score || 0);
  });

  state.filtered = list;
  state.page = 1;
  renderView();
}

function renderPagination() {
  const totalPages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));
  if (state.filtered.length === 0) {
    els.pagination.innerHTML = '';
    return;
  }
  els.pagination.innerHTML = `
    <span class="brand-sub">Trang ${state.page} / ${totalPages}</span>
    <div style="display:flex;gap:8px">
      <button type="button" class="btn btn-sm" id="pg-prev" ${state.page <= 1 ? 'disabled' : ''}>← Trước</button>
      <button type="button" class="btn btn-sm" id="pg-next" ${state.page >= totalPages ? 'disabled' : ''}>Sau →</button>
    </div>
  `;
  document.getElementById('pg-prev')?.addEventListener('click', () => {
    if (state.page > 1) { state.page -= 1; renderView(); }
  });
  document.getElementById('pg-next')?.addEventListener('click', () => {
    if (state.page < totalPages) { state.page += 1; renderView(); }
  });
}

function renderView() {
  renderKpis(els.kpiGrid, state.filtered);
  els.resultCount.textContent = `Hiển thị ${state.filtered.length} / ${state.allPosts.length} bài viết`;

  if (state.filtered.length === 0) {
    els.postsContainer.innerHTML = `
      <div class="state-box" role="status">
        <h3>Không tìm thấy bài viết phù hợp</h3>
        <p>Thử thay đổi từ khóa hoặc xóa bộ lọc hiện tại để xem lại toàn bộ dữ liệu.</p>
        <button type="button" class="btn btn-primary" id="empty-reset-btn">Xóa bộ lọc</button>
      </div>
    `;
    document.getElementById('empty-reset-btn')?.addEventListener('click', resetFilters);
    renderPagination();
    return;
  }

  const start = (state.page - 1) * state.pageSize;
  const slice = state.filtered.slice(start, start + state.pageSize);
  els.postsContainer.innerHTML =
    state.viewMode === 'table' ? renderPostsTable(slice) : renderPostsGrid(slice);
  renderPagination();
}

function resetFilters() {
  els.search.value = '';
  els.pageFilter.value = '';
  els.prodFilter.value = '';
  els.tierFilter.value = '';
  els.adsFilter.value = '';
  els.sortSelect.value = 'score_desc';
  applyFilters();
}

function formatZaloPostText(p) {
  return [
    `📊 [3AE Research] #${p.stt} — ${p.page} (${getTier(p)})`,
    `🎯 Hook: ${p.hook}`,
    `🔥 Score: ${p.score} | React: ${p.reactions} | Cmt: ${p.comments} | Share: ${p.shares}`,
    p.post_url ? `🔗 ${p.post_url}` : '',
  ].filter(Boolean).join('\n');
}

function linkifyText(text) {
  const escaped = escapeHtml(text || '—');
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    return `<a href="${url}" target="_blank" rel="noopener" style="color:var(--brand);word-break:break-all">${url}</a>`;
  });
}

function openDetailModal(stt) {
  const post = state.allPosts.find((p) => String(p.stt) === String(stt));
  if (!post) return;
  state.lastFocused = document.activeElement;
  els.modalTitle.textContent = `#${post.stt} • ${post.page}`;

  const linksHtml = [
    post.post_url
      ? `<div><strong>Link bài viết / Ads:</strong> <a href="${escapeHtml(post.post_url)}" target="_blank" rel="noopener" style="color:var(--brand);word-break:break-all">${escapeHtml(post.post_url)}</a></div>`
      : '',
    post.video_url && post.video_url !== post.post_url
      ? `<div><strong>Link Video / Reel:</strong> <a href="${escapeHtml(post.video_url)}" target="_blank" rel="noopener" style="color:var(--brand);word-break:break-all">${escapeHtml(post.video_url)}</a></div>`
      : '',
    post.page_url
      ? `<div><strong>Link Fanpage:</strong> <a href="${escapeHtml(post.page_url)}" target="_blank" rel="noopener" style="color:var(--brand);word-break:break-all">${escapeHtml(post.page_url)}</a></div>`
      : '',
    post.cta
      ? `<div><strong>CTA / Link bán hàng:</strong> ${linkifyText(post.cta)}</div>`
      : '',
  ].filter(Boolean).join('');

  els.modalBody.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
      ${tierBadgeHtml(getTier(post))}
      <span class="badge badge-c">${escapeHtml(post.type || 'Post')}</span>
      ${adsBadgeHtml(post)}
      <span class="badge badge-b">Score: ${post.score}</span>
    </div>
    ${post.thumb_url ? `<img src="${escapeHtml(post.thumb_url)}" alt="Ảnh bài viết" style="width:100%;max-height:320px;object-fit:contain;border-radius:8px;background:#f1f5f9;margin-bottom:12px">` : ''}
    <p><strong>Hook:</strong> ${escapeHtml(post.hook || '—')}</p>
    <p><strong>Caption:</strong></p>
    <pre style="white-space:pre-wrap;font-family:inherit;background:var(--surface-muted);padding:12px;border-radius:8px;font-size:0.8125rem">${escapeHtml(post.caption || 'Không có caption')}</pre>
    ${linksHtml ? `<div style="margin-top:12px;padding:12px;border:1px solid var(--border);border-radius:8px;background:var(--bg);display:flex;flex-direction:column;gap:6px;font-size:0.8125rem">${linksHtml}</div>` : ''}
    <p style="margin-top:12px"><strong>Đánh giá:</strong> ${escapeHtml(post.eval_text || '—')}</p>
    <p class="hook-meta">React: ${post.reactions} • Comment: ${post.comments} • Share: ${post.shares} • ER: ${escapeHtml(post.er || '—')}</p>
  `;
  els.modalFoot.innerHTML = `
    ${post.post_url ? `<a class="btn" href="${escapeHtml(post.post_url)}" target="_blank" rel="noopener">Mở bài viết</a>` : ''}
    ${post.video_url && post.video_url !== post.post_url ? `<a class="btn" href="${escapeHtml(post.video_url)}" target="_blank" rel="noopener">▶ Xem Video</a>` : ''}
    ${post.post_url ? `<button type="button" class="btn" id="modal-copy-link">Copy Link</button>` : ''}
    <button type="button" class="btn btn-primary" id="modal-send-zalo">Gửi bài này qua Zalo</button>
  `;
  document.getElementById('modal-copy-link')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(post.post_url || '');
      showToast('Đã copy link bài viết!');
    } catch {
      showToast('Không thể copy tự động, hãy bấm vào link trực tiếp.', true);
    }
  });
  document.getElementById('modal-send-zalo')?.addEventListener('click', async () => {
    try {
      const target = els.zaloTarget.value || state.zalo?.chat_id || '';
      await sendZaloMessage(target, formatZaloPostText(post));
      showToast('Đã gửi bài viết qua Zalo Bot thành công!');
    } catch (err) {
      showToast(err.message, true);
    }
  });
  els.modal.showModal();
  els.modalClose.focus();
}

function closeModal() {
  if (els.modal.open) {
    els.modal.close();
    state.lastFocused?.focus?.();
  }
}

els.modalClose.addEventListener('click', closeModal);
els.modal.addEventListener('click', (e) => {
  if (e.target === els.modal) closeModal();
});

els.postsContainer.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const stt = btn.dataset.stt;
  if (btn.dataset.action === 'detail') openDetailModal(stt);
  if (btn.dataset.action === 'zalo') {
    const post = state.allPosts.find((p) => String(p.stt) === String(stt));
    if (!post) return;
    try {
      btn.disabled = true;
      const target = els.zaloTarget.value || state.zalo?.chat_id || '';
      await sendZaloMessage(target, formatZaloPostText(post));
      showToast(`Đã gửi bài #${stt} qua Zalo!`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  }
});

// Filter events
[els.search, els.pageFilter, els.prodFilter, els.tierFilter, els.adsFilter, els.sortSelect]
  .forEach((el) => el.addEventListener('input', applyFilters));
els.resetBtn.addEventListener('click', resetFilters);
document.getElementById('btn-winning-ads')?.addEventListener('click', () => {
  els.adsFilter.value = 'winning';
  els.sortSelect.value = 'ad_days_desc';
  applyFilters();
});

els.viewTableBtn.addEventListener('click', () => {
  state.viewMode = 'table';
  els.viewTableBtn.setAttribute('aria-pressed', 'true');
  els.viewGridBtn.setAttribute('aria-pressed', 'false');
  renderView();
});
els.viewGridBtn.addEventListener('click', () => {
  state.viewMode = 'grid';
  els.viewTableBtn.setAttribute('aria-pressed', 'false');
  els.viewGridBtn.setAttribute('aria-pressed', 'true');
  renderView();
});

// AI Chat
function appendChat(text, isUser) {
  const div = document.createElement('div');
  div.className = `chat-msg ${isUser ? 'is-user' : 'is-ai'}`;
  div.textContent = text;
  els.aiLog.appendChild(div);
  els.aiLog.scrollTop = els.aiLog.scrollHeight;
}

document.querySelectorAll('.chip-prompt').forEach((btn) => {
  btn.addEventListener('click', () => {
    els.aiInput.value = btn.textContent.trim();
    els.aiInput.focus();
  });
});

els.aiForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = els.aiInput.value.trim();
  if (!q) return;
  appendChat(q, true);
  els.aiInput.value = '';
  els.aiSubmit.disabled = true;
  els.aiSubmit.textContent = 'Đang phân tích...';
  try {
    const res = await askAiResearch(q);
    appendChat(res.answer, false);
  } catch (err) {
    appendChat(`Lỗi: ${err.message}`, false);
  } finally {
    els.aiSubmit.disabled = false;
    els.aiSubmit.textContent = 'Gửi câu hỏi';
  }
});

// Zalo Panel
els.zaloFillTop.addEventListener('click', () => {
  const top3 = [...state.allPosts].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
  els.zaloMessage.value =
    '🔥 TOP 3 CONTENT GIA DỤNG HIỆU QUẢ NHẤT:\n\n' +
    top3.map((p, i) => `${i + 1}. [${p.page}] Score ${p.score}\n🎯 ${p.hook}`).join('\n\n');
});

els.zaloForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const target = els.zaloTarget.value;
  const msg = els.zaloMessage.value.trim();
  if (!msg) return;
  els.zaloSendBtn.disabled = true;
  try {
    await sendZaloMessage(target, msg);
    showToast('Đã gửi tin nhắn qua Zalo Bot thành công!');
    els.zaloMessage.value = '';
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.zaloSendBtn.disabled = false;
  }
});

// Init
async function init() {
  try {
    const [postsData, zaloData] = await Promise.all([fetchPosts(), fetchZaloStatus()]);
    state.allPosts = postsData.posts || [];
    state.zalo = zaloData;

    els.subtitle.textContent = `Dữ liệu sống (${state.allPosts.length} bài viết • TikTok + FB Organic + Meta Ads)`;
    els.enginePill.className = 'status-pill is-online';
    els.engineLabel.textContent = zaloData.static_mode
      ? 'GitHub Pages Online'
      : `${zaloData.engine || 'Rust Native'} • LLM ${zaloData.llm_enabled ? 'Bật' : 'Tắt'}`;

    els.zaloPill.className = zaloData.static_mode
      ? 'status-pill'
      : zaloData.ok ? 'status-pill is-online' : 'status-pill is-error';
    els.zaloLabel.textContent = zaloData.static_mode
      ? 'Chế độ xem Web'
      : zaloData.ok
      ? `Zalo: ${zaloData.account_name || 'Online'}`
      : 'Zalo: Offline';

    const chats = zaloData.chats || [];
    els.zaloTarget.innerHTML = chats
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.type === 'group' ? 'Nhóm' : 'Riêng')}: ${escapeHtml(c.name || c.id)}</option>`)
      .join('');
    els.zaloDetails.innerHTML = `
      <p><strong>Bot:</strong> ${escapeHtml(zaloData.display_name)} (${escapeHtml(zaloData.account_name)})</p>
      <p><strong>Chat mặc định:</strong> ${escapeHtml(zaloData.chat_id)}</p>
      <p><strong>Số hội thoại đã lưu:</strong> ${chats.length}</p>
      <p><strong>AI LLM:</strong> ${zaloData.llm_enabled ? 'Đã kết nối Omni API' : 'Chưa cấu hình'}</p>
    `;

    populateFilters(state.allPosts);
    renderLeaderboard(els.leaderboard, state.allPosts);
    renderAnalytics(document.getElementById('analytics-container'), state.allPosts);
    applyFilters();
  } catch (err) {
    els.postsContainer.innerHTML = `
      <div class="state-box" role="alert">
        <h3>Không thể tải dữ liệu Dashboard</h3>
        <p>${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-primary" onclick="location.reload()">Thử lại</button>
      </div>
    `;
  }
}

init();
