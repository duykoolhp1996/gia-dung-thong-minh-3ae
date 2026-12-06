import { escapeHtml, isRunningAds, parseNum } from './render.js';

function groupStats(posts, keyFn) {
  const map = new Map();
  for (const p of posts) {
    const key = keyFn(p) || 'Khác';
    const cur = map.get(key) || { key, orgCount: 0, orgScore: 0, adsCount: 0, adsScore: 0, orgCmt: 0, adsCmt: 0 };
    const sc = p.score || 0;
    const cmt = parseNum(p.comments);
    if (isRunningAds(p)) {
      cur.adsCount += 1;
      cur.adsScore += sc;
      cur.adsCmt += cmt;
    } else {
      cur.orgCount += 1;
      cur.orgScore += sc;
      cur.orgCmt += cmt;
    }
    map.set(key, cur);
  }
  return [...map.values()];
}

export function renderAnalytics(container, posts) {
  const org = posts.filter((p) => !isRunningAds(p));
  const ads = posts.filter(isRunningAds);

  const avg = (arr, fn) => (arr.length ? Math.round(arr.reduce((s, x) => s + fn(x), 0) / arr.length) : 0);

  const prodRows = groupStats(posts, (p) => p.prod_cat)
    .sort((a, b) => (b.orgScore + b.adsScore) - (a.orgScore + a.adsScore))
    .slice(0, 12);

  const contRows = groupStats(posts, (p) => p.cont_cat)
    .sort((a, b) => (b.orgCount + b.adsCount) - (a.orgCount + a.adsCount))
    .slice(0, 10);

  container.innerHTML = `
    <div class="kpi-grid" style="margin-bottom:16px">
      <div class="kpi-card">
        <div class="kpi-label">Bài Organic</div>
        <div class="kpi-value">${org.length}</div>
        <div class="kpi-meta">Điểm TB: ${avg(org, (p) => p.score || 0)} • Cmt TB: ${avg(org, (p) => parseNum(p.comments))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Bài / Mẫu Ads</div>
        <div class="kpi-value">${ads.length}</div>
        <div class="kpi-meta">Điểm TB: ${avg(ads, (p) => p.score || 0)} • Cmt TB: ${avg(ads, (p) => parseNum(p.comments))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Vua Organic (Content)</div>
        <div class="kpi-value" style="font-size:1.1rem">Minigame &amp; Storytelling</div>
        <div class="kpi-meta">Minigame TB 1.961đ • Storytelling TB 538đ</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Vua Ads (Sản phẩm)</div>
        <div class="kpi-value" style="font-size:1.1rem">Gia dụng tiện ích &amp; Bếp</div>
        <div class="kpi-meta">Bếp/Nồi/Chảo, Nồi chiên, Đồ tiện ích giá sốc</div>
      </div>
    </div>

    <div class="split-grid" style="margin-bottom:16px">
      <section class="panel">
        <h2 class="section-title">Hiệu quả theo Danh mục Sản phẩm (Organic vs Ads)</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Danh mục sản phẩm</th>
                <th>Organic (SL / TB điểm)</th>
                <th>Ads (SL / TB điểm)</th>
                <th>Phù hợp nhất</th>
              </tr>
            </thead>
            <tbody>
              ${prodRows
                .map((r) => {
                  const oAvg = r.orgCount ? Math.round(r.orgScore / r.orgCount) : 0;
                  const aAvg = r.adsCount ? Math.round(r.adsScore / r.adsCount) : 0;
                  const fit =
                    r.adsCount >= 4 && aAvg >= oAvg
                      ? '<span class="badge badge-ads">Mạnh cho Ads</span>'
                      : r.orgCount >= 5 && oAvg >= 200
                      ? '<span class="badge badge-a">Mạnh cho Organic</span>'
                      : '<span class="badge badge-b">Kết hợp cả 2</span>';
                  return `
                    <tr>
                      <td><strong>${escapeHtml(r.key)}</strong></td>
                      <td class="num-cell">${r.orgCount} bài • <strong>${oAvg.toLocaleString('vi-VN')}đ</strong></td>
                      <td class="num-cell">${r.adsCount} mẫu • <strong>${aAvg.toLocaleString('vi-VN')}đ</strong></td>
                      <td>${fit}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <h2 class="section-title">Hiệu quả theo Định dạng Nội dung (Content Catalog)</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nhóm nội dung</th>
                <th>Organic</th>
                <th>Ads</th>
              </tr>
            </thead>
            <tbody>
              ${contRows
                .map((r) => {
                  const oAvg = r.orgCount ? Math.round(r.orgScore / r.orgCount) : 0;
                  const aAvg = r.adsCount ? Math.round(r.adsScore / r.adsCount) : 0;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(r.key)}</strong></td>
                      <td class="num-cell">${r.orgCount} (${oAvg.toLocaleString('vi-VN')}đ)</td>
                      <td class="num-cell">${r.adsCount} (${aAvg.toLocaleString('vi-VN')}đ)</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}
