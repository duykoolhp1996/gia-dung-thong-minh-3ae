(() => {
  'use strict';

  const STORAGE_KEY = '3ae_product_research_hub_v1';
  const SEED = window.PRODUCT_RESEARCH_SEED;

  if (!SEED || !Array.isArray(SEED.products)) {
    console.error('PRODUCT_RESEARCH_SEED missing');
    return;
  }

  const STATUS_CLASS = {
    'Mới': 'status-moi',
    'Đang Research': 'status-research',
    'Chốt lấy mẫu': 'status-chot',
    'Đang test mẫu': 'status-test',
    'Duyệt nhập': 'status-duyet',
    'Loại': 'status-loai'
  };

  function buildInitialState() {
    const research = {};
    SEED.products.forEach(p => {
      research[p.id] = {
        status: p.defaultStatus || 'Mới',
        shortlisted: false,
        qaChecks: {},
        fxRateVnd: SEED.defaults.fxRateVnd,
        manualUsd: null,
        shippingPerUnitVnd: SEED.defaults.shippingPerUnitVnd,
        importDutyPct: SEED.defaults.importDutyPct,
        vatPct: SEED.defaults.vatPct,
        targetSellingPriceVnd: 0,
        competitorPriceVnd: 0,
        competitorLink: '',
        notes: p.notes || ''
      };
    });
    return {
      customProducts: [],
      research,
      globalFxRate: SEED.defaults.fxRateVnd
    };
  }

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return buildInitialState();
      const parsed = JSON.parse(raw);
      const base = buildInitialState();
      const merged = {
        customProducts: Array.isArray(parsed.customProducts) ? parsed.customProducts : [],
        research: { ...base.research, ...(parsed.research || {}) },
        globalFxRate: Number(parsed.globalFxRate) || SEED.defaults.fxRateVnd
      };
      // Ensure every custom product has a research record
      merged.customProducts.forEach(p => {
        if (!merged.research[p.id]) {
          merged.research[p.id] = {
            status: p.defaultStatus || 'Mới',
            shortlisted: false,
            qaChecks: {},
            fxRateVnd: merged.globalFxRate,
            manualUsd: null,
            shippingPerUnitVnd: SEED.defaults.shippingPerUnitVnd,
            importDutyPct: SEED.defaults.importDutyPct,
            vatPct: SEED.defaults.vatPct,
            targetSellingPriceVnd: 0,
            competitorPriceVnd: 0,
            competitorLink: '',
            notes: p.notes || ''
          };
        }
      });
      return merged;
    } catch (e) {
      return buildInitialState();
    }
  }

  let persisted = loadPersisted();

  const ui = {
    moq: SEED.defaults.defaultMoq || '500',
    view: 'card',
    search: '',
    supplier: 'all',
    segment: 'all',
    capacity: 'all',
    status: 'all',
    onlyShortlist: false,
    onlyCcc: false,
    onlyNtc: false,
    onlyWarning: false,
    sort: 'default',
    compareIds: [],
    activeDrawerId: null
  };

  function savePersisted() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch (e) {
      showToast('Không thể lưu vào localStorage');
    }
  }

  function getAllProducts() {
    return [...persisted.customProducts, ...SEED.products];
  }

  function getProductById(id) {
    return getAllProducts().find(p => p.id === id) || null;
  }

  function getResearch(id) {
    if (!persisted.research[id]) {
      const p = getProductById(id);
      persisted.research[id] = {
        status: (p && p.defaultStatus) || 'Mới',
        shortlisted: false,
        qaChecks: {},
        fxRateVnd: persisted.globalFxRate,
        manualUsd: null,
        shippingPerUnitVnd: SEED.defaults.shippingPerUnitVnd,
        importDutyPct: SEED.defaults.importDutyPct,
        vatPct: SEED.defaults.vatPct,
        targetSellingPriceVnd: 0,
        competitorPriceVnd: 0,
        competitorLink: '',
        notes: (p && p.notes) || ''
      };
    }
    return persisted.research[id];
  }

  function getUnitUsd(product, moq, res) {
    const fromTier = product.pricesUsd && product.pricesUsd[moq];
    if (typeof fromTier === 'number' && !Number.isNaN(fromTier)) return fromTier;
    if (res && typeof res.manualUsd === 'number' && res.manualUsd > 0) return res.manualUsd;
    return null;
  }

  function calcFinance(product, moq) {
    const res = getResearch(product.id);
    const usd = getUnitUsd(product, moq, res);
    const fx = Number(res.fxRateVnd) || persisted.globalFxRate;
    const ship = Number(res.shippingPerUnitVnd) || 0;
    const dutyPct = Number(res.importDutyPct) || 0;
    const vatPct = Number(res.vatPct) || 0;
    const targetPrice = Number(res.targetSellingPriceVnd) || 0;

    if (usd === null) {
      return {
        usd: null,
        landedCostVnd: null,
        grossProfitVnd: null,
        grossMarginPct: null
      };
    }

    const cifVnd = usd * fx;
    const dutyVnd = cifVnd * (dutyPct / 100);
    const vatVnd = (cifVnd + dutyVnd) * (vatPct / 100);
    const landedCostVnd = Math.round(cifVnd + dutyVnd + vatVnd + ship);
    const grossProfitVnd = targetPrice > 0 ? Math.round(targetPrice - landedCostVnd) : null;
    const grossMarginPct = (targetPrice > 0 && grossProfitVnd !== null)
      ? Number(((grossProfitVnd / targetPrice) * 100).toFixed(1))
      : null;

    return { usd, landedCostVnd, grossProfitVnd, grossMarginPct };
  }

  function calcQaScore(id) {
    const res = getResearch(id);
    const total = SEED.qaCriteria.length;
    if (!total) return 0;
    const checked = SEED.qaCriteria.filter(c => Boolean(res.qaChecks && res.qaChecks[c.id])).length;
    return Math.round((checked / total) * 100);
  }

  function fmtUsd(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return 'Chưa có giá';
    return `$${Number(val).toFixed(2)}`;
  }

  function fmtVnd(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return '—';
    return `${Math.round(val).toLocaleString('vi-VN')} ₫`;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function populateDynamicSelects() {
    const products = getAllProducts();
    const suppliers = [...new Set(products.map(p => p.supplier))];
    const segments = [...new Set([...SEED.defaults.segments, ...products.map(p => p.segment)])];

    const supSel = document.getElementById('filterSupplier');
    const prevSup = supSel.value || 'all';
    supSel.innerHTML = `<option value="all">NCC: Tất cả (${suppliers.length})</option>` +
      suppliers.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    supSel.value = suppliers.includes(prevSup) ? prevSup : 'all';

    const segSel = document.getElementById('filterSegment');
    const prevSeg = segSel.value || 'all';
    segSel.innerHTML = `<option value="all">Phân khúc: Tất cả</option>` +
      segments.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    segSel.value = segments.includes(prevSeg) ? prevSeg : 'all';
  }

  function getFilteredProducts() {
    const q = ui.search.trim().toLowerCase();
    const list = getAllProducts().filter(p => {
      const res = getResearch(p.id);
      if (ui.supplier !== 'all' && p.supplier !== ui.supplier) return false;
      if (ui.segment !== 'all' && p.segment !== ui.segment) return false;
      if (ui.capacity !== 'all') {
        if (ui.capacity === 'other') {
          if ([5000, 10000, 20000].includes(p.capacityMah)) return false;
        } else if (Number(p.capacityMah) !== Number(ui.capacity)) {
          return false;
        }
      }
      if (ui.status !== 'all' && res.status !== ui.status) return false;
      if (ui.onlyShortlist && !res.shortlisted) return false;
      if (ui.onlyCcc && !(p.certs || []).includes('CCC')) return false;
      if (ui.onlyNtc && p.hasNtc !== true) return false;
      if (ui.onlyWarning && !p.warning) return false;

      if (q) {
        const hay = [
          p.model, p.variantLabel, p.supplier, p.catalogBatch,
          p.segment, p.powerW, p.features, p.warning, res.notes,
          (p.certs || []).join(' '), (p.colors || []).join(' ')
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (ui.sort === 'price-asc') {
      list.sort((a, b) => {
        const pa = calcFinance(a, ui.moq).usd ?? Infinity;
        const pb = calcFinance(b, ui.moq).usd ?? Infinity;
        return pa - pb;
      });
    } else if (ui.sort === 'price-desc') {
      list.sort((a, b) => {
        const pa = calcFinance(a, ui.moq).usd ?? -1;
        const pb = calcFinance(b, ui.moq).usd ?? -1;
        return pb - pa;
      });
    } else if (ui.sort === 'qa-desc') {
      list.sort((a, b) => calcQaScore(b.id) - calcQaScore(a.id));
    } else if (ui.sort === 'margin-desc') {
      list.sort((a, b) => {
        const ma = calcFinance(a, ui.moq).grossMarginPct ?? -999;
        const mb = calcFinance(b, ui.moq).grossMarginPct ?? -999;
        return mb - ma;
      });
    }

    return list;
  }

  function renderKpisAndPipeline() {
    const all = getAllProducts();
    const total = all.length;
    let shortlisted = 0;
    let landedSum = 0;
    let landedCount = 0;
    let qaSum = 0;

    const statusCounts = {};
    SEED.defaults.statuses.forEach(s => { statusCounts[s] = 0; });

    all.forEach(p => {
      const res = getResearch(p.id);
      if (res.shortlisted) shortlisted++;
      const fin = calcFinance(p, ui.moq);
      if (fin.landedCostVnd !== null) {
        landedSum += fin.landedCostVnd;
        landedCount++;
      }
      qaSum += calcQaScore(p.id);
      statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
    });

    document.getElementById('kpiTotalSkus').textContent = String(total);
    document.getElementById('kpiShortlisted').textContent = String(shortlisted);
    document.getElementById('kpiMoqLabel').textContent = ui.moq;
    document.getElementById('kpiAvgLanded').textContent = landedCount ? fmtVnd(landedSum / landedCount) : '—';
    document.getElementById('kpiAvgQa').textContent = total ? `${Math.round(qaSum / total)}%` : '0%';
    document.getElementById('heroFxDisplay').textContent = `${persisted.globalFxRate.toLocaleString('vi-VN')} ₫`;

    const kpiShortBtn = document.getElementById('kpiShortlistBtn');
    kpiShortBtn.setAttribute('aria-pressed', String(ui.onlyShortlist));

    const strip = document.getElementById('pipelineStrip');
    strip.innerHTML = [
      `<button type="button" class="pipe-pill ${ui.status === 'all' ? 'is-active' : ''}" data-status="all">
        <span>Tất cả</span><span class="pipe-count">${total}</span>
      </button>`,
      ...SEED.defaults.statuses.map(st => `
        <button type="button" class="pipe-pill ${ui.status === st ? 'is-active' : ''}" data-status="${esc(st)}">
          <span>${esc(st)}</span><span class="pipe-count">${statusCounts[st] || 0}</span>
        </button>
      `)
    ].join('');

    strip.querySelectorAll('.pipe-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.status;
        ui.status = (ui.status === next && next !== 'all') ? 'all' : next;
        render();
      });
    });
  }

  function openLightbox(src, caption) {
    if (!src) return;
    document.getElementById('lightboxImg').src = src;
    document.getElementById('lightboxImg').alt = caption || 'Ảnh sản phẩm';
    document.getElementById('lightboxCaption').textContent = caption || '';
    document.getElementById('lightboxBackdrop').hidden = false;
  }

  function closeLightbox() {
    document.getElementById('lightboxBackdrop').hidden = true;
    document.getElementById('lightboxImg').src = '';
  }

  function renderCardMedia(p) {
    if (p.image) {
      const cap = `${p.model} — ${p.variantLabel} (${p.supplier})`;
      return `
        <div class="sku-media" data-zoom-img="${esc(p.image)}" data-zoom-cap="${esc(cap)}" role="button" tabindex="0" aria-label="Phóng to ảnh ${esc(p.model)}">
          <img src="${esc(p.image)}" alt="${esc(p.model)}" loading="lazy" />
          <span class="sku-zoom-pill">🔍 Phóng to</span>
        </div>
      `;
    }
    return `
      <div class="sku-media sku-media--empty" aria-label="Chưa có ảnh sản phẩm">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
        <span>${esc(p.supplier)} · Chưa có ảnh</span>
      </div>
    `;
  }

  function renderCardView(products) {
    return `<div class="card-grid">${products.map(p => {
      const res = getResearch(p.id);
      const fin = calcFinance(p, ui.moq);
      const qa = calcQaScore(p.id);
      const isCompared = ui.compareIds.includes(p.id);
      const hasCcc = (p.certs || []).includes('CCC');
      const stCls = STATUS_CLASS[res.status] || 'status-moi';

      return `
        <article class="sku-card ${isCompared ? 'sku-card--compared' : ''}" data-id="${esc(p.id)}">
          ${renderCardMedia(p)}
          <div class="sku-head">
            <div>
              <div class="sku-model-row">
                <span class="sku-model" data-open-drawer="${esc(p.id)}" role="button" tabindex="0">${esc(p.model)}</span>
                <span class="status-badge ${stCls}">${esc(res.status)}</span>
              </div>
              <div class="sku-variant">${esc(p.variantLabel)}</div>
              <div class="sku-supplier">${esc(p.supplier)} · ${esc(p.catalogBatch)}</div>
            </div>
            <div class="sku-top-actions">
              <button type="button" class="star-btn" data-star="${esc(p.id)}" aria-pressed="${res.shortlisted}" aria-label="Shortlist ${esc(p.model)}" title="Đánh dấu Shortlist">★</button>
              <label class="compare-check" title="Chọn so sánh (tối đa 4 SKU)">
                <input type="checkbox" data-compare="${esc(p.id)}" ${isCompared ? 'checked' : ''} />
                <span>So sánh</span>
              </label>
            </div>
          </div>

          <div class="badge-row">
            <span class="badge badge-seg">${esc(p.segment)}</span>
            ${hasCcc ? '<span class="badge badge-ccc">CCC 3C</span>' : ''}
            ${p.hasNtc === true ? '<span class="badge badge-ntc">NTC</span>' : ''}
            ${(p.certs || []).filter(c => c !== 'CCC').map(c => `<span class="badge badge-cert">${esc(c)}</span>`).join('')}
            ${p.warning ? '<span class="badge badge-warn">⚠ Kiểm tra</span>' : ''}
          </div>

          <div class="price-strip">
            <div class="price-cell">
              <span class="price-label">Giá xưởng (${ui.moq} pcs)</span>
              ${fin.usd !== null
                ? `<strong class="price-usd">${fmtUsd(fin.usd)}</strong>`
                : `<span class="price-null">Chưa có giá</span>`}
            </div>
            <div class="price-cell">
              <span class="price-label">Giá vốn về kho</span>
              <strong class="price-vnd">${fmtVnd(fin.landedCostVnd)}</strong>
            </div>
          </div>

          <p class="sku-features">${esc(p.features)}</p>

          ${p.warning ? `<div class="sku-warning">⚠ ${esc(p.warning)}</div>` : ''}

          <div class="sku-footer">
            <div class="qa-mini">
              <div class="qa-mini-top">
                <span>QA Readiness</span>
                <span>${qa}%${fin.grossMarginPct !== null ? ` · Biên ${fin.grossMarginPct}%` : ''}</span>
              </div>
              <div class="qa-bar"><div class="qa-bar-fill" style="width:${qa}%"></div></div>
            </div>
            <button type="button" class="btn btn-dark" data-open-drawer="${esc(p.id)}">Audit &amp; Tính giá</button>
          </div>
        </article>
      `;
    }).join('')}</div>`;
  }

  function renderTableView(products) {
    return `
      <div class="table-wrap">
        <table class="sku-table">
          <thead>
            <tr>
              <th>★</th>
              <th>SS</th>
              <th>Model / Biến thể</th>
              <th>NCC</th>
              <th>Phân khúc</th>
              <th>Giá ${ui.moq} pcs</th>
              <th>Giá vốn VNĐ</th>
              <th>Biên LN</th>
              <th>Chứng nhận</th>
              <th>QA</th>
              <th>Trạng thái</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${products.map(p => {
              const res = getResearch(p.id);
              const fin = calcFinance(p, ui.moq);
              const qa = calcQaScore(p.id);
              const isCompared = ui.compareIds.includes(p.id);
              const stCls = STATUS_CLASS[res.status] || 'status-moi';
              return `
                <tr>
                  <td><button type="button" class="star-btn" data-star="${esc(p.id)}" aria-pressed="${res.shortlisted}" aria-label="Shortlist ${esc(p.model)}">★</button></td>
                  <td><input type="checkbox" data-compare="${esc(p.id)}" ${isCompared ? 'checked' : ''} aria-label="So sánh ${esc(p.model)}" /></td>
                  <td>
                    <div class="table-model-cell">
                      ${p.image
                        ? `<img class="table-thumb" src="${esc(p.image)}" alt="${esc(p.model)}" loading="lazy" data-zoom-img="${esc(p.image)}" data-zoom-cap="${esc(p.model + ' — ' + p.variantLabel)}" />`
                        : `<span class="table-thumb table-thumb--empty">N/A</span>`}
                      <div>
                        <strong class="sku-model" data-open-drawer="${esc(p.id)}" role="button" tabindex="0">${esc(p.model)}</strong>
                        <div class="sku-supplier">${esc(p.variantLabel)} ${p.warning ? '⚠' : ''}</div>
                      </div>
                    </div>
                  </td>
                  <td>${esc(p.supplier)}<div class="sku-supplier">${esc(p.catalogBatch)}</div></td>
                  <td><span class="badge badge-seg">${esc(p.segment)}</span></td>
                  <td><strong>${fmtUsd(fin.usd)}</strong></td>
                  <td><strong>${fmtVnd(fin.landedCostVnd)}</strong></td>
                  <td>${fin.grossMarginPct !== null ? `<strong>${fin.grossMarginPct}%</strong>` : '—'}</td>
                  <td>
                    <div class="badge-row">
                      ${(p.certs || []).includes('CCC') ? '<span class="badge badge-ccc">3C</span>' : ''}
                      ${p.hasNtc === true ? '<span class="badge badge-ntc">NTC</span>' : ''}
                    </div>
                  </td>
                  <td><strong>${qa}%</strong></td>
                  <td><span class="status-badge ${stCls}">${esc(res.status)}</span></td>
                  <td><button type="button" class="btn btn-outline" data-open-drawer="${esc(p.id)}">Audit</button></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function bindCatalogEvents() {
    const container = document.getElementById('catalogContainer');
    container.querySelectorAll('[data-open-drawer]').forEach(el => {
      el.addEventListener('click', () => openDrawer(el.dataset.openDrawer));
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDrawer(el.dataset.openDrawer);
        }
      });
    });

    container.querySelectorAll('[data-star]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.dataset.star;
        const res = getResearch(id);
        res.shortlisted = !res.shortlisted;
        savePersisted();
        render();
      });
    });

    container.querySelectorAll('[data-compare]').forEach(cb => {
      cb.addEventListener('change', e => {
        const id = cb.dataset.compare;
        toggleCompare(id, cb.checked);
      });
    });
  }

  function toggleCompare(id, shouldAdd) {
    const exists = ui.compareIds.includes(id);
    if (shouldAdd && !exists) {
      if (ui.compareIds.length >= 4) {
        showToast('Chỉ chọn tối đa 4 SKU để so sánh song song');
        render();
        return;
      }
      ui.compareIds.push(id);
    } else if (!shouldAdd && exists) {
      ui.compareIds = ui.compareIds.filter(x => x !== id);
    }
    renderCompareBar();
    render();
  }

  function renderCompareBar() {
    const bar = document.getElementById('compareBar');
    const chips = document.getElementById('compareChips');
    const openBtn = document.getElementById('btnOpenCompare');

    if (ui.compareIds.length === 0) {
      bar.hidden = true;
      return;
    }

    bar.hidden = false;
    chips.innerHTML = ui.compareIds.map(id => {
      const p = getProductById(id);
      if (!p) return '';
      return `
        <span class="compare-chip">
          <span>${esc(p.model)} (${esc(p.variantLabel)})</span>
          <button type="button" data-remove-compare="${esc(id)}" aria-label="Bỏ ${esc(p.model)}">&times;</button>
        </span>
      `;
    }).join('');

    chips.querySelectorAll('[data-remove-compare]').forEach(btn => {
      btn.addEventListener('click', () => toggleCompare(btn.dataset.removeCompare, false));
    });

    openBtn.disabled = ui.compareIds.length < 2;
    openBtn.textContent = `So sánh ngay (${ui.compareIds.length})`;
  }

  function openDrawer(id) {
    const p = getProductById(id);
    if (!p) return;
    ui.activeDrawerId = id;
    renderDrawerContent();
    document.getElementById('drawerBackdrop').hidden = false;
    document.getElementById('drawerCloseBtn').focus();
  }

  function closeDrawer() {
    ui.activeDrawerId = null;
    document.getElementById('drawerBackdrop').hidden = true;
  }

  function renderDrawerContent() {
    const id = ui.activeDrawerId;
    const p = getProductById(id);
    if (!p) return;
    const res = getResearch(id);
    const fin = calcFinance(p, ui.moq);
    const qa = calcQaScore(id);

    document.getElementById('drawerTitle').textContent = `${p.model} — ${p.variantLabel}`;
    document.getElementById('drawerSubtitle').textContent = `${p.supplier} · ${p.catalogBatch} · Màu: ${(p.colors || []).join(', ')}`;
    document.getElementById('drawerBadges').innerHTML = [
      `<span class="badge badge-seg">${esc(p.segment)}</span>`,
      ...(p.certs || []).map(c => `<span class="badge ${c === 'CCC' ? 'badge-ccc' : 'badge-cert'}">${esc(c)}</span>`),
      p.hasNtc === true ? '<span class="badge badge-ntc">NTC</span>' : ''
    ].join('');

    const starBtn = document.getElementById('drawerStarBtn');
    starBtn.setAttribute('aria-pressed', String(res.shortlisted));

    const cmpBtn = document.getElementById('drawerCompareBtn');
    const isCompared = ui.compareIds.includes(id);
    cmpBtn.textContent = isCompared ? '✓ Đang chọn so sánh' : '+ Chọn so sánh';

    const marginCls = fin.grossMarginPct === null ? ''
      : fin.grossMarginPct >= 30 ? 'margin-good'
      : fin.grossMarginPct >= 15 ? 'margin-mid'
      : 'margin-low';

    const body = document.getElementById('drawerBody');
    body.innerHTML = `
      ${p.image ? `
        <div class="drawer-photo-card" data-zoom-img="${esc(p.image)}" data-zoom-cap="${esc(p.model + ' — ' + p.variantLabel + ' (' + p.supplier + ')')}" role="button" tabindex="0" aria-label="Phóng to ảnh ${esc(p.model)}">
          <img src="${esc(p.image)}" alt="${esc(p.model)}" />
          <span class="sku-zoom-pill">🔍 Nhấn để xem ảnh lớn</span>
        </div>
      ` : ''}
      ${p.warning ? `<div class="sku-warning" style="margin-bottom:1rem;"><strong>⚠ Cảnh báo nguồn hàng:</strong> ${esc(p.warning)}</div>` : ''}

      <div class="drawer-section">
        <div class="drawer-sec-head">
          <h3 class="drawer-sec-title">Trạng thái &amp; Thông số</h3>
          <select id="drawerStatusSelect" class="select-ctrl" aria-label="Trạng thái Research">
            ${SEED.defaults.statuses.map(st => `<option value="${esc(st)}" ${res.status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
          </select>
        </div>
        <p style="font-size:0.875rem;color:var(--text-secondary);margin-bottom:0.4rem;">${esc(p.features)}</p>
        <p style="font-size:0.75rem;color:var(--text-muted);">${esc(p.originalPriceNote || '')}</p>
        <div class="moq-matrix">
          ${SEED.defaults.moqTiers.map(tier => `
            <div class="moq-tile ${ui.moq === tier ? 'is-active' : ''}">
              <span>${tier} pcs</span>
              <strong>${fmtUsd(p.pricesUsd ? p.pricesUsd[tier] : null)}</strong>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="drawer-section">
        <div class="drawer-sec-head">
          <h3 class="drawer-sec-title">Checklist QA Nguồn hàng (A–H)</h3>
          <strong id="drawerQaPct" style="color:#047857;">${qa}%</strong>
        </div>
        <div class="qa-bar" style="margin-bottom:0.75rem;height:8px;">
          <div id="drawerQaFill" class="qa-bar-fill" style="width:${qa}%"></div>
        </div>
        <div class="qa-list">
          ${SEED.qaCriteria.map(c => {
            const checked = Boolean(res.qaChecks && res.qaChecks[c.id]);
            return `
              <label class="qa-item ${checked ? 'is-checked' : ''}">
                <input type="checkbox" data-qa-id="${esc(c.id)}" ${checked ? 'checked' : ''} />
                <span class="qa-code">${esc(c.code)}</span>
                <div>
                  <div class="qa-item-title">${esc(c.title)}</div>
                  <div class="qa-item-desc">${esc(c.description)}</div>
                </div>
              </label>
            `;
          }).join('')}
        </div>
      </div>

      <div class="drawer-section">
        <div class="drawer-sec-head">
          <h3 class="drawer-sec-title">Tính Giá vốn về kho &amp; Biên lợi nhuận (MOQ ${ui.moq})</h3>
        </div>
        <div class="calc-grid">
          <label class="field">
            <span>Tỷ giá USD/VNĐ</span>
            <input type="number" id="calcFx" value="${res.fxRateVnd}" step="100" min="1000" />
          </label>
          <label class="field">
            <span>Giá xưởng USD (${p.pricesUsd && p.pricesUsd[ui.moq] !== null ? 'từ bảng giá' : 'nhập tay'})</span>
            <input type="number" id="calcManualUsd" value="${fin.usd !== null ? fin.usd : ''}" step="0.01" min="0" ${p.pricesUsd && p.pricesUsd[ui.moq] !== null ? 'disabled' : 'placeholder="VD: 8.50"'} />
          </label>
          <label class="field">
            <span>Vận chuyển UN 3480 / sp (VNĐ)</span>
            <input type="number" id="calcShip" value="${res.shippingPerUnitVnd}" step="1000" min="0" />
          </label>
          <label class="field">
            <span>Thuế NK (%) — CO Form E = 0%</span>
            <input type="number" id="calcDuty" value="${res.importDutyPct}" step="0.5" min="0" max="100" />
          </label>
          <label class="field">
            <span>Thuế VAT (%)</span>
            <input type="number" id="calcVat" value="${res.vatPct}" step="0.5" min="0" max="100" />
          </label>
          <label class="field">
            <span>Giá bán dự kiến (VNĐ)</span>
            <input type="number" id="calcTarget" value="${res.targetSellingPriceVnd || ''}" step="10000" min="0" placeholder="VD: 390000" />
          </label>
        </div>

        <div class="calc-results">
          <div class="calc-out">
            <span>Giá vốn về kho</span>
            <strong id="outLanded">${fmtVnd(fin.landedCostVnd)}</strong>
          </div>
          <div class="calc-out">
            <span>Lợi nhuận gộp</span>
            <strong id="outProfit">${fin.grossProfitVnd !== null ? fmtVnd(fin.grossProfitVnd) : '—'}</strong>
          </div>
          <div class="calc-out">
            <span>Biên lợi nhuận</span>
            <strong id="outMargin" class="${marginCls}">${fin.grossMarginPct !== null ? `${fin.grossMarginPct}%` : '—'}</strong>
          </div>
        </div>
      </div>

      <div class="drawer-section">
        <div class="drawer-sec-head">
          <h3 class="drawer-sec-title">Ghi chú Research &amp; Đối thủ</h3>
        </div>
        <div class="calc-grid">
          <label class="field">
            <span>Giá thị trường / Đối thủ (VNĐ)</span>
            <input type="number" id="resCompPrice" value="${res.competitorPriceVnd || ''}" step="10000" min="0" placeholder="VD: 450000" />
          </label>
          <label class="field">
            <span>Link tham khảo đối thủ</span>
            <input type="url" id="resCompLink" value="${esc(res.competitorLink || '')}" placeholder="https://shopee.vn/..." />
          </label>
        </div>
        <label class="field">
          <span>Ghi chú chi tiết</span>
          <textarea id="resNotes" rows="3" placeholder="Ghi chú mẫu test, cell pin, đàm phán xưởng...">${esc(res.notes || '')}</textarea>
        </label>
      </div>
    `;

    // Bind Drawer events
    document.getElementById('drawerStatusSelect').addEventListener('change', e => {
      res.status = e.target.value;
      savePersisted();
      render();
    });

    body.querySelectorAll('[data-qa-id]').forEach(cb => {
      cb.addEventListener('change', () => {
        if (!res.qaChecks) res.qaChecks = {};
        res.qaChecks[cb.dataset.qaId] = cb.checked;
        cb.closest('.qa-item').classList.toggle('is-checked', cb.checked);
        const newQa = calcQaScore(id);
        document.getElementById('drawerQaPct').textContent = `${newQa}%`;
        document.getElementById('drawerQaFill').style.width = `${newQa}%`;
        savePersisted();
        render();
      });
    });

    const updateCalc = () => {
      res.fxRateVnd = Number(document.getElementById('calcFx').value) || SEED.defaults.fxRateVnd;
      persisted.globalFxRate = res.fxRateVnd;
      const manInput = document.getElementById('calcManualUsd');
      if (!manInput.disabled) {
        const v = parseFloat(manInput.value);
        res.manualUsd = Number.isNaN(v) ? null : v;
      }
      res.shippingPerUnitVnd = Number(document.getElementById('calcShip').value) || 0;
      res.importDutyPct = Number(document.getElementById('calcDuty').value) || 0;
      res.vatPct = Number(document.getElementById('calcVat').value) || 0;
      res.targetSellingPriceVnd = Number(document.getElementById('calcTarget').value) || 0;

      savePersisted();
      const updated = calcFinance(p, ui.moq);
      document.getElementById('outLanded').textContent = fmtVnd(updated.landedCostVnd);
      document.getElementById('outProfit').textContent = updated.grossProfitVnd !== null ? fmtVnd(updated.grossProfitVnd) : '—';
      const mEl = document.getElementById('outMargin');
      mEl.textContent = updated.grossMarginPct !== null ? `${updated.grossMarginPct}%` : '—';
      mEl.className = updated.grossMarginPct === null ? ''
        : updated.grossMarginPct >= 30 ? 'margin-good'
        : updated.grossMarginPct >= 15 ? 'margin-mid'
        : 'margin-low';
      render();
    };

    ['calcFx', 'calcManualUsd', 'calcShip', 'calcDuty', 'calcVat', 'calcTarget'].forEach(elId => {
      const el = document.getElementById(elId);
      if (el) el.addEventListener('input', updateCalc);
    });

    document.getElementById('resCompPrice').addEventListener('input', e => {
      res.competitorPriceVnd = Number(e.target.value) || 0;
      savePersisted();
    });
    document.getElementById('resCompLink').addEventListener('input', e => {
      res.competitorLink = e.target.value.trim();
      savePersisted();
    });
    document.getElementById('resNotes').addEventListener('input', e => {
      res.notes = e.target.value;
      savePersisted();
    });
  }

  function openCompareModal() {
    if (ui.compareIds.length < 2) return;
    const skus = ui.compareIds.map(getProductById).filter(Boolean);
    const fins = skus.map(p => calcFinance(p, ui.moq));
    const qas = skus.map(p => calcQaScore(p.id));

    const validPrices = fins.map(f => f.usd).filter(v => v !== null);
    const minUsd = validPrices.length ? Math.min(...validPrices) : null;
    const validLanded = fins.map(f => f.landedCostVnd).filter(v => v !== null);
    const minLanded = validLanded.length ? Math.min(...validLanded) : null;
    const maxQa = Math.max(...qas);
    const validMargins = fins.map(f => f.grossMarginPct).filter(v => v !== null);
    const maxMargin = validMargins.length ? Math.max(...validMargins) : null;

    const body = document.getElementById('compareMatrixBody');
    body.innerHTML = `
      <div class="compare-table-wrap">
        <table class="compare-table">
          <thead>
            <tr>
              <th>Tiêu chí</th>
              ${skus.map(p => `<td>
                ${p.image ? `<img class="compare-thumb" src="${esc(p.image)}" alt="${esc(p.model)}" data-zoom-img="${esc(p.image)}" data-zoom-cap="${esc(p.model + ' — ' + p.variantLabel)}" />` : ''}
                <strong>${esc(p.model)}</strong>
                <div class="sku-supplier">${esc(p.supplier)} · ${esc(p.catalogBatch)}</div>
              </td>`).join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Biến thể / Phân khúc</th>
              ${skus.map(p => `<td>${esc(p.variantLabel)}<br/><span class="badge badge-seg">${esc(p.segment)}</span></td>`).join('')}
            </tr>
            <tr>
              <th>Giá 100 / 500 / 1000 / 3000</th>
              ${skus.map((p, idx) => {
                const isBest = minUsd !== null && fins[idx].usd === minUsd;
                return `<td class="${isBest ? 'best-cell' : ''}">
                  100: ${fmtUsd(p.pricesUsd?.['100'])}<br/>
                  500: ${fmtUsd(p.pricesUsd?.['500'])}<br/>
                  1000: ${fmtUsd(p.pricesUsd?.['1000'])}<br/>
                  3000: ${fmtUsd(p.pricesUsd?.['3000'])}
                </td>`;
              }).join('')}
            </tr>
            <tr>
              <th>Giá vốn về kho (${ui.moq} pcs)</th>
              ${fins.map(f => `<td class="${minLanded !== null && f.landedCostVnd === minLanded ? 'best-cell' : ''}"><strong>${fmtVnd(f.landedCostVnd)}</strong></td>`).join('')}
            </tr>
            <tr>
              <th>Biên lợi nhuận</th>
              ${fins.map(f => `<td class="${maxMargin !== null && f.grossMarginPct === maxMargin ? 'best-cell' : ''}">${f.grossMarginPct !== null ? `<strong>${f.grossMarginPct}%</strong> (${fmtVnd(f.grossProfitVnd)})` : '—'}</td>`).join('')}
            </tr>
            <tr>
              <th>Điểm QA Readiness</th>
              ${qas.map(q => `<td class="${q === maxQa && maxQa > 0 ? 'best-cell' : ''}"><strong>${q}%</strong></td>`).join('')}
            </tr>
            <tr>
              <th>Chứng nhận &amp; NTC</th>
              ${skus.map(p => `<td>${(p.certs || []).join(', ') || '—'}${p.hasNtc === true ? ' · <strong>NTC</strong>' : ''}</td>`).join('')}
            </tr>
            <tr>
              <th>Tính năng</th>
              ${skus.map(p => `<td>${esc(p.features)}</td>`).join('')}
            </tr>
            <tr>
              <th>Trạng thái / Cảnh báo</th>
              ${skus.map(p => {
                const r = getResearch(p.id);
                return `<td><span class="status-badge ${STATUS_CLASS[r.status] || 'status-moi'}">${esc(r.status)}</span>${p.warning ? `<div style="margin-top:0.35rem;color:#B91C1C;font-size:0.75rem;">⚠ ${esc(p.warning)}</div>` : ''}</td>`;
              }).join('')}
            </tr>
          </tbody>
        </table>
      </div>
    `;
    document.getElementById('compareBackdrop').hidden = false;
  }

  function exportCsv() {
    const headers = [
      'Model', 'Variant', 'Supplier', 'Batch', 'Segment', 'Capacity_mAh', 'Power',
      'Price_100_USD', 'Price_500_USD', 'Price_1000_USD', 'Price_3000_USD',
      `Landed_Cost_${ui.moq}_VND`, 'Target_Selling_VND', 'Gross_Margin_Pct',
      'QA_Score_Pct', 'Status', 'Shortlisted', 'Certs', 'Has_NTC', 'Warning',
      'Competitor_Price_VND', 'Competitor_Link', 'Notes'
    ];
    const csvEsc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = getAllProducts().map(p => {
      const r = getResearch(p.id);
      const f = calcFinance(p, ui.moq);
      return [
        p.model, p.variantLabel, p.supplier, p.catalogBatch, p.segment, p.capacityMah, p.powerW,
        p.pricesUsd?.['100'] ?? '', p.pricesUsd?.['500'] ?? '', p.pricesUsd?.['1000'] ?? '', p.pricesUsd?.['3000'] ?? '',
        f.landedCostVnd ?? '', r.targetSellingPriceVnd || '', f.grossMarginPct ?? '',
        calcQaScore(p.id), r.status, r.shortlisted ? 'Yes' : 'No',
        (p.certs || []).join('/'), p.hasNtc === true ? 'Yes' : '',
        p.warning || '', r.competitorPriceVnd || '', r.competitorLink || '', r.notes || ''
      ].map(csvEsc).join(',');
    });
    const csv = '\uFEFF' + [headers.map(csvEsc).join(','), ...rows].join('\r\n');
    downloadBlob(csv, 'text/csv;charset=utf-8;', `3ae_product_research_${new Date().toISOString().slice(0, 10)}.csv`);
    showToast('Đã xuất file CSV (UTF-8 cho Excel)');
  }

  function exportJson() {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), ...persisted }, null, 2);
    downloadBlob(payload, 'application/json', `3ae_product_research_backup_${new Date().toISOString().slice(0, 10)}.json`);
    showToast('Đã xuất file sao lưu JSON');
  }

  function downloadBlob(content, type, filename) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function render() {
    populateDynamicSelects();
    renderKpisAndPipeline();

    const filtered = getFilteredProducts();
    const total = getAllProducts().length;
    document.getElementById('resultCount').textContent = `${filtered.length} / ${total} SKU`;

    const hasFilter = ui.search || ui.supplier !== 'all' || ui.segment !== 'all' ||
      ui.capacity !== 'all' || ui.status !== 'all' || ui.onlyShortlist ||
      ui.onlyCcc || ui.onlyNtc || ui.onlyWarning;
    document.getElementById('btnClearFilters').hidden = !hasFilter;

    document.getElementById('toggleShortlist').setAttribute('aria-pressed', String(ui.onlyShortlist));
    document.getElementById('toggleCcc').setAttribute('aria-pressed', String(ui.onlyCcc));
    document.getElementById('toggleNtc').setAttribute('aria-pressed', String(ui.onlyNtc));
    document.getElementById('toggleWarning').setAttribute('aria-pressed', String(ui.onlyWarning));

    const container = document.getElementById('catalogContainer');
    const emptyState = document.getElementById('emptyState');

    if (filtered.length === 0) {
      container.innerHTML = '';
      emptyState.hidden = false;
    } else {
      emptyState.hidden = true;
      container.innerHTML = ui.view === 'card' ? renderCardView(filtered) : renderTableView(filtered);
      bindCatalogEvents();
    }

    renderCompareBar();
  }

  function clearAllFilters() {
    ui.search = '';
    ui.supplier = 'all';
    ui.segment = 'all';
    ui.capacity = 'all';
    ui.status = 'all';
    ui.onlyShortlist = false;
    ui.onlyCcc = false;
    ui.onlyNtc = false;
    ui.onlyWarning = false;
    document.getElementById('searchInput').value = '';
    document.getElementById('searchClear').hidden = true;
    document.getElementById('filterSupplier').value = 'all';
    document.getElementById('filterSegment').value = 'all';
    document.getElementById('filterCapacity').value = 'all';
    render();
  }

  function init() {
    // Search
    const searchInput = document.getElementById('searchInput');
    const searchClear = document.getElementById('searchClear');
    searchInput.addEventListener('input', () => {
      ui.search = searchInput.value;
      searchClear.hidden = !ui.search;
      render();
    });
    searchClear.addEventListener('click', () => {
      ui.search = '';
      searchInput.value = '';
      searchClear.hidden = true;
      render();
    });

    // MOQ buttons
    document.querySelectorAll('.moq-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.moq = btn.dataset.moq;
        document.querySelectorAll('.moq-btn').forEach(b => {
          const active = b.dataset.moq === ui.moq;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        if (ui.activeDrawerId) renderDrawerContent();
        render();
      });
    });

    // View toggle
    const btnCard = document.getElementById('btnViewCard');
    const btnTable = document.getElementById('btnViewTable');
    btnCard.addEventListener('click', () => {
      ui.view = 'card';
      btnCard.classList.add('is-active'); btnCard.setAttribute('aria-pressed', 'true');
      btnTable.classList.remove('is-active'); btnTable.setAttribute('aria-pressed', 'false');
      render();
    });
    btnTable.addEventListener('click', () => {
      ui.view = 'table';
      btnTable.classList.add('is-active'); btnTable.setAttribute('aria-pressed', 'true');
      btnCard.classList.remove('is-active'); btnCard.setAttribute('aria-pressed', 'false');
      render();
    });

    // Selects
    document.getElementById('filterSupplier').addEventListener('change', e => { ui.supplier = e.target.value; render(); });
    document.getElementById('filterSegment').addEventListener('change', e => { ui.segment = e.target.value; render(); });
    document.getElementById('filterCapacity').addEventListener('change', e => { ui.capacity = e.target.value; render(); });
    document.getElementById('sortSelect').addEventListener('change', e => { ui.sort = e.target.value; render(); });

    // Quick toggles
    document.getElementById('kpiShortlistBtn').addEventListener('click', () => { ui.onlyShortlist = !ui.onlyShortlist; render(); });
    document.getElementById('toggleShortlist').addEventListener('click', () => { ui.onlyShortlist = !ui.onlyShortlist; render(); });
    document.getElementById('toggleCcc').addEventListener('click', () => { ui.onlyCcc = !ui.onlyCcc; render(); });
    document.getElementById('toggleNtc').addEventListener('click', () => { ui.onlyNtc = !ui.onlyNtc; render(); });
    document.getElementById('toggleWarning').addEventListener('click', () => { ui.onlyWarning = !ui.onlyWarning; render(); });

    document.getElementById('btnClearFilters').addEventListener('click', clearAllFilters);
    document.getElementById('btnEmptyReset').addEventListener('click', clearAllFilters);

    // Drawer events
    document.getElementById('drawerCloseBtn').addEventListener('click', closeDrawer);
    document.getElementById('drawerDoneBtn').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', e => {
      if (e.target.id === 'drawerBackdrop') closeDrawer();
    });
    document.getElementById('drawerStarBtn').addEventListener('click', () => {
      if (!ui.activeDrawerId) return;
      const r = getResearch(ui.activeDrawerId);
      r.shortlisted = !r.shortlisted;
      savePersisted();
      renderDrawerContent();
      render();
    });
    document.getElementById('drawerCompareBtn').addEventListener('click', () => {
      if (!ui.activeDrawerId) return;
      const exists = ui.compareIds.includes(ui.activeDrawerId);
      toggleCompare(ui.activeDrawerId, !exists);
      renderDrawerContent();
    });

    // Compare bar & modal
    document.getElementById('btnOpenCompare').addEventListener('click', openCompareModal);
    document.getElementById('btnClearCompare').addEventListener('click', () => {
      ui.compareIds = [];
      render();
    });
    document.getElementById('compareCloseBtn').addEventListener('click', () => {
      document.getElementById('compareBackdrop').hidden = true;
    });
    document.getElementById('compareBackdrop').addEventListener('click', e => {
      if (e.target.id === 'compareBackdrop') document.getElementById('compareBackdrop').hidden = true;
    });

    // Add Product Modal
    const addBackdrop = document.getElementById('addBackdrop');
    const addForm = document.getElementById('addProductForm');
    document.getElementById('btnOpenAddModal').addEventListener('click', () => {
      addForm.reset();
      addBackdrop.hidden = false;
      addForm.querySelector('[name="model"]').focus();
    });
    document.getElementById('addCloseBtn').addEventListener('click', () => { addBackdrop.hidden = true; });
    document.getElementById('addCancelBtn').addEventListener('click', () => { addBackdrop.hidden = true; });
    addBackdrop.addEventListener('click', e => {
      if (e.target.id === 'addBackdrop') addBackdrop.hidden = true;
    });

    addForm.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(addForm);
      const model = String(fd.get('model') || '').trim();
      const supplier = String(fd.get('supplier') || '').trim();
      if (!model || !supplier) return;

      const cap = Number(fd.get('capacityMah')) || 10000;
      const powerW = String(fd.get('powerW') || '').trim() || '22.5W';
      const parseNum = k => {
        const v = parseFloat(fd.get(k));
        return Number.isNaN(v) ? null : v;
      };
      const certs = fd.getAll('certs').map(String);
      const hasNtc = fd.get('hasNtc') === '1';
      const colors = String(fd.get('colors') || '').split(',').map(s => s.trim()).filter(Boolean);

      const newProduct = {
        id: `custom-${Date.now()}`,
        model,
        variantLabel: `${cap}mAh · ${powerW}`,
        supplier,
        catalogBatch: 'Tự thêm',
        image: String(fd.get('image') || '').trim(),
        segment: String(fd.get('segment') || 'Khác'),
        capacityMah: cap,
        powerW,
        colors: colors.length ? colors : ['Đen'],
        pricesUsd: {
          '100': parseNum('price100'),
          '500': parseNum('price500'),
          '1000': parseNum('price1000'),
          '3000': parseNum('price3000')
        },
        originalPriceNote: 'Sản phẩm tự thêm vào danh sách Research',
        certs,
        hasNtc: hasNtc ? true : null,
        features: String(fd.get('features') || '').trim() || 'Chưa nhập mô tả tính năng.',
        warning: '',
        defaultStatus: 'Mới',
        notes: String(fd.get('notes') || '').trim()
      };

      persisted.customProducts.unshift(newProduct);
      getResearch(newProduct.id);
      savePersisted();
      addBackdrop.hidden = true;
      render();
      showToast(`Đã thêm SKU ${model}`);
    });

    // Import / Export / Reset
    document.getElementById('btnExportCsv').addEventListener('click', exportCsv);
    document.getElementById('btnExportJson').addEventListener('click', exportJson);

    document.getElementById('inputImportJson').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || typeof parsed !== 'object' || !parsed.research) {
            throw new Error('Invalid format');
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
          persisted = loadPersisted();
          render();
          showToast('Đã khôi phục dữ liệu từ JSON');
        } catch (err) {
          showToast('File JSON không hợp lệ');
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    document.getElementById('btnResetSeed').addEventListener('click', () => {
      if (!window.confirm('Khôi phục toàn bộ trạng thái Research về dữ liệu gốc ban đầu?')) return;
      localStorage.removeItem(STORAGE_KEY);
      persisted = buildInitialState();
      ui.compareIds = [];
      closeDrawer();
      clearAllFilters();
      showToast('Đã khôi phục dữ liệu gốc');
    });

    // Lightbox global delegation & close
    document.addEventListener('click', e => {
      const target = e.target.closest('[data-zoom-img]');
      if (target) {
        e.stopPropagation();
        openLightbox(target.dataset.zoomImg, target.dataset.zoomCap || '');
      }
    });
    document.getElementById('lightboxCloseBtn').addEventListener('click', closeLightbox);
    document.getElementById('lightboxBackdrop').addEventListener('click', e => {
      if (e.target.id === 'lightboxBackdrop') closeLightbox();
    });

    // Global Escape key
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (!document.getElementById('lightboxBackdrop').hidden) {
          closeLightbox();
          return;
        }
        closeDrawer();
        document.getElementById('compareBackdrop').hidden = true;
        document.getElementById('addBackdrop').hidden = true;
      }
    });

    // Expose API for testing/inspection
    window.RESEARCH_HUB = {
      exportCsv,
      exportJson,
      getState: () => ({ ui, persisted, count: getAllProducts().length })
    };

    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
