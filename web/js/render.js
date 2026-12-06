export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseNum(val) {
  const cleaned = String(val ?? '').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function getTier(post) {
  const ev = String(post.eval_text || '').toUpperCase();
  if (ev.includes('TIER S') || post.score >= 150) return 'S';
  if (ev.includes('TIER A') || post.score >= 80) return 'A';
  if (ev.includes('TIER B') || post.score >= 30) return 'B';
  return 'C';
}

export function tierBadgeHtml(tier) {
  const cls = `badge badge-${tier.toLowerCase()}`;
  return `<span class="${cls}">Tier ${escapeHtml(tier)}</span>`;
}

export function isRunningAds(post) {
  const pt = String(post.type || '').trim().toLowerCase();
  if (pt.startsWith('ads')) return true;
  const s = String(post.ads_status || '').trim().toLowerCase();
  if (!s || s.includes('không') || s.includes('chưa') || s === 'no' || s === 'organic') {
    return false;
  }
  return s.includes('đang chạy') || s.includes('chạy ads') || s.includes('active') || s.includes('có');
}

export function adsBadgeHtml(post) {
  if (!isRunningAds(post)) return '';
  const days = post.ad_days || 0;
  if (post.is_winning_ad) {
    return `<span class="badge badge-ads">Winning Ad${days > 0 ? ` (${days}d)` : ''}</span>`;
  }
  return `<span class="badge badge-ads">Ads${days > 0 ? ` (${days}d)` : ''}</span>`;
}

export function renderKpis(container, posts) {
  const pages = new Set(posts.map((p) => p.page).filter(Boolean));
  const tierS = posts.filter((p) => getTier(p) === 'S').length;
  const tierA = posts.filter((p) => getTier(p) === 'A').length;
  const adsCount = posts.filter(isRunningAds).length;
  const avgScore = posts.length
    ? Math.round(posts.reduce((sum, p) => sum + (p.score || 0), 0) / posts.length)
    : 0;

  container.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Tổng bài viết</div>
      <div class="kpi-value">${posts.length.toLocaleString('vi-VN')}</div>
      <div class="kpi-meta">Từ ${pages.size} Fanpage gia dụng</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Bài hiệu quả cao</div>
      <div class="kpi-value">${tierS + tierA}</div>
      <div class="kpi-meta">${tierS} Tier S • ${tierA} Tier A</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Điểm trung bình</div>
      <div class="kpi-value">${avgScore.toLocaleString('vi-VN')}</div>
      <div class="kpi-meta">Weighted Score toàn bộ lọc</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Đang chạy Ads</div>
      <div class="kpi-value">${adsCount}</div>
      <div class="kpi-meta">${posts.length ? Math.round((adsCount * 100) / posts.length) : 0}% tổng bài viết</div>
    </div>
  `;
}

export function renderPostsTable(posts) {
  const rows = posts
    .map((p) => {
      const tier = getTier(p);
      const ads = adsBadgeHtml(p);
      const thumb = p.thumb_url
        ? `<img class="thumb-sm" src="${escapeHtml(p.thumb_url)}" alt="Ảnh minh họa bài ${escapeHtml(p.stt)}" loading="lazy">`
        : `<div class="thumb-placeholder">${(p.video_url || (p.post_url||'').includes('reel')) ? '▶ Video' : 'No img'}</div>`;

      return `
        <tr>
          <td>${thumb}</td>
          <td>
            <div style="font-weight:600">${escapeHtml(p.page)}</div>
            <div class="hook-meta">#${escapeHtml(p.stt)} • ${escapeHtml(p.type || 'Post')} ${ads}</div>
          </td>
          <td class="hook-cell">
            <div class="hook-title">${escapeHtml(p.hook || '(Không có hook)')}</div>
            <div class="hook-meta">${escapeHtml(p.prod_cat || 'Gia dụng')} • ${escapeHtml(p.date || '')}</div>
          </td>
          <td>${tierBadgeHtml(tier)}</td>
          <td class="num-cell"><strong>${(p.score || 0).toLocaleString('vi-VN')}</strong></td>
          <td class="num-cell">${parseNum(p.reactions).toLocaleString('vi-VN')}</td>
          <td class="num-cell">${parseNum(p.comments).toLocaleString('vi-VN')}</td>
          <td class="num-cell">${parseNum(p.shares).toLocaleString('vi-VN')}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-sm" data-action="detail" data-stt="${escapeHtml(p.stt)}">Chi tiết</button>
              ${(p.video_url || (p.post_url||'').includes('reel') || (p.post_url||'').includes('videos')) ? `<a class="btn btn-sm" href="${escapeHtml(p.video_url || p.post_url)}" target="_blank" rel="noopener">▶ Video</a>` : ''}
              <button type="button" class="btn btn-sm" data-action="zalo" data-stt="${escapeHtml(p.stt)}">Gửi Zalo</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Ảnh</th>
            <th>Fanpage</th>
            <th>Hook &amp; Danh mục</th>
            <th>Hạng</th>
            <th>Score</th>
            <th>React</th>
            <th>Cmt</th>
            <th>Share</th>
            <th>Thao tác</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

export function renderPostsGrid(posts) {
  const cards = posts
    .map((p) => {
      const tier = getTier(p);
      const ads = adsBadgeHtml(p);
      const media = p.thumb_url
        ? `<img src="${escapeHtml(p.thumb_url)}" alt="Ảnh bài ${escapeHtml(p.stt)}" loading="lazy">`
        : `<div class="thumb-placeholder" style="width:100%;height:100%">${(p.video_url || (p.post_url||'').includes('reel')) ? '▶ Video / Reel' : 'Chưa có ảnh cache'}</div>`;

      return `
        <article class="post-card">
          <div class="post-card-media">${media}</div>
          <div class="post-card-body">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <strong style="font-size:0.8125rem">${escapeHtml(p.page)}</strong>
              <div style="display:flex;gap:4px">${tierBadgeHtml(tier)}${ads}</div>
            </div>
            <div class="hook-title">${escapeHtml(p.hook || '(Không có hook)')}</div>
            <div class="hook-meta">Score: <strong>${p.score}</strong> • React: ${parseNum(p.reactions).toLocaleString('vi-VN')} • Cmt: ${parseNum(p.comments).toLocaleString('vi-VN')}</div>
          </div>
          <div class="post-card-actions">
            <button type="button" class="btn btn-sm" style="flex:1" data-action="detail" data-stt="${escapeHtml(p.stt)}">Xem chi tiết</button>
            <button type="button" class="btn btn-sm btn-primary" data-action="zalo" data-stt="${escapeHtml(p.stt)}">Gửi Zalo</button>
          </div>
        </article>
      `;
    })
    .join('');

  return `<div class="cards-grid">${cards}</div>`;
}

export function renderLeaderboard(container, posts) {
  const map = new Map();
  for (const p of posts) {
    if (!p.page) continue;
    const prev = map.get(p.page) || { page: p.page, count: 0, totalScore: 0 };
    prev.count += 1;
    prev.totalScore += p.score || 0;
    map.set(p.page, prev);
  }
  const top = [...map.values()]
    .sort((a, b) => b.totalScore - a.totalScore)
    .slice(0, 10);

  container.innerHTML = top
    .map(
      (item, idx) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--surface-muted)">
        <div>
          <strong>${idx + 1}. ${escapeHtml(item.page)}</strong>
          <div class="hook-meta">${item.count} bài viết</div>
        </div>
        <span class="badge badge-b">${item.totalScore.toLocaleString('vi-VN')} đ</span>
      </div>
    `
    )
    .join('');
}
