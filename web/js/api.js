export async function fetchPosts() {
  try {
    const res = await fetch('/api/posts');
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        return await res.json();
      }
    }
  } catch {
    // Fallback to static snapshot (e.g., GitHub Pages)
  }

  const staticRes = await fetch('./data/posts.json');
  if (!staticRes.ok) {
    throw new Error(`Lỗi tải dữ liệu bài viết (${staticRes.status})`);
  }
  const data = await staticRes.json();
  const isSubdirWeb = window.location.pathname.includes('/web');
  if (isSubdirWeb && Array.isArray(data.posts)) {
    data.posts = data.posts.map((p) => ({
      ...p,
      thumb_url: p.thumb_url && p.thumb_url.startsWith('/media_cache/')
        ? `..${p.thumb_url}`
        : p.thumb_url,
    }));
  }
  return data;
}

export async function fetchZaloStatus() {
  try {
    const res = await fetch('/api/zalo/status');
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        return await res.json();
      }
    }
  } catch {
    // Static mode on GitHub Pages
  }
  return {
    ok: false,
    static_mode: true,
    engine: 'GitHub Pages Online',
    llm_enabled: false,
    chats: [],
  };
}

export async function sendZaloMessage(chatId, text) {
  const res = await fetch('/api/zalo/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || 'Chức năng gửi Zalo yêu cầu chạy trên máy local (Rust Server :8799).');
  }
  return data;
}

export async function askAiResearch(question) {
  const res = await fetch('/api/ai/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, session_id: 'web-dashboard' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || 'Trợ lý AI trực tiếp yêu cầu kết nối Rust Server local (:8799).');
  }
  return data;
}
