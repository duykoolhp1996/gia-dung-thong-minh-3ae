#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tiny_http::{Header, Method, Response, Server, StatusCode};

const PORT: u16 = 8799;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct ChatEntry {
    id: String,
    name: String,
    #[serde(rename = "type")]
    chat_type: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct BotConfig {
    bot_token: String,
    bot_id: String,
    account_name: String,
    display_name: String,
    #[serde(default = "default_api_base")]
    api_base: String,
    #[serde(default)]
    chat_id: String,
    #[serde(default)]
    chat_name: String,
    #[serde(default)]
    chats: Vec<ChatEntry>,
    #[serde(default)]
    llm_base_url: String,
    #[serde(default)]
    llm_api_key: String,
    #[serde(default = "default_model")]
    llm_model: String,
    #[serde(default = "default_fallback_model")]
    llm_fallback_model: String,
}

fn default_api_base() -> String {
    "https://bot-api.zapps.me".to_string()
}
fn default_model() -> String {
    "free".to_string()
}
fn default_fallback_model() -> String {
    "combo-fast".to_string()
}

#[derive(Clone, Debug)]
struct PostRow {
    stt: String,
    page: String,
    page_url: String,
    date: String,
    post_type: String,
    hook: String,
    caption: String,
    cta: String,
    reactions: String,
    comments: String,
    shares: String,
    post_url: String,
    prod_cat: String,
    cont_cat: String,
    video_url: String,
    followers: String,
    score: i64,
    er_str: String,
    outlier: String,
    cmt_like: String,
    hook_type: String,
    ads_status: String,
    eval_text: String,
}

struct AppState {
    base_dir: PathBuf,
    config_path: PathBuf,
    csv_path: PathBuf,
    log_path: PathBuf,
    cfg_lock: Mutex<()>,
    history: Mutex<HashMap<String, Vec<(String, String)>>>,
    seen_msgs: Mutex<HashSet<String>>,
}

impl AppState {
    fn log(&self, msg: &str) {
        println!("{}", msg);
        if let Ok(mut f) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.log_path)
        {
            let _ = writeln!(f, "{}", msg);
        }
    }

    fn load_cfg(&self) -> Result<BotConfig, String> {
        let _g = self.cfg_lock.lock().unwrap();
        let raw = fs::read_to_string(&self.config_path)
            .map_err(|e| format!("Cannot read config: {}", e))?;
        let cleaned = raw.trim_start_matches('\u{feff}');
        serde_json::from_str(cleaned).map_err(|e| format!("Invalid config JSON: {}", e))
    }

    fn save_cfg(&self, cfg: &BotConfig) -> Result<(), String> {
        let _g = self.cfg_lock.lock().unwrap();
        let json_str =
            serde_json::to_string_pretty(cfg).map_err(|e| format!("Serialize error: {}", e))?;
        fs::write(&self.config_path, json_str).map_err(|e| format!("Write error: {}", e))
    }

    fn load_rows(&self) -> Vec<PostRow> {
        let mut out = Vec::new();
        let Ok(raw) = fs::read_to_string(&self.csv_path) else {
            return out;
        };
        let cleaned = raw.trim_start_matches('\u{feff}');
        let mut rdr = csv::ReaderBuilder::new()
            .flexible(true)
            .from_reader(cleaned.as_bytes());
        for rec in rdr.records().flatten() {
            let get = |i: usize| rec.get(i).unwrap_or("").trim().to_string();
            let score = get(17).parse::<i64>().unwrap_or(0);
            out.push(PostRow {
                stt: get(0),
                page: get(1),
                page_url: get(2),
                date: get(3),
                post_type: get(4),
                hook: get(5),
                caption: get(6),
                cta: get(7),
                reactions: get(8),
                comments: get(9),
                shares: get(10),
                post_url: get(11),
                prod_cat: get(12),
                cont_cat: get(13),
                video_url: get(15),
                followers: get(16),
                score,
                er_str: get(18),
                outlier: get(19),
                cmt_like: get(20),
                hook_type: get(21),
                ads_status: get(23),
                eval_text: get(24),
            });
        }
        out
    }
}

fn resolve_base_dir() -> PathBuf {
    let candidates = [
        std::env::current_dir().ok(),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf())),
        Some(PathBuf::from(
            r"c:\Users\My_PC\Documents\Gia Dung Thông Minh 3AE",
        )),
    ];
    for c in candidates.into_iter().flatten() {
        if c.join("Bao_Cao_Visual_227_Bai.html").exists() {
            return c;
        }
        if let Some(p) = c.parent() {
            if p.join("Bao_Cao_Visual_227_Bai.html").exists() {
                return p.to_path_buf();
            }
        }
        if let Some(pp) = c.parent().and_then(|x| x.parent()) {
            if pp.join("Bao_Cao_Visual_227_Bai.html").exists() {
                return pp.to_path_buf();
            }
        }
    }
    PathBuf::from(r"c:\Users\My_PC\Documents\Gia Dung Thông Minh 3AE")
}

fn zalo_get(cfg: &BotConfig, endpoint: &str, timeout_secs: u64) -> Value {
    let base = cfg.api_base.trim_end_matches('/');
    let url = format!("{}/bot{}/{}", base, cfg.bot_token, endpoint);
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(timeout_secs))
        .build();
    match agent.get(&url).call() {
        Ok(resp) => resp.into_json().unwrap_or_else(|_| json!({"ok": false})),
        Err(ureq::Error::Status(_, resp)) => {
            resp.into_json().unwrap_or_else(|_| json!({"ok": false}))
        }
        Err(e) => json!({"ok": false, "description": e.to_string()}),
    }
}

fn zalo_post(cfg: &BotConfig, endpoint: &str, payload: &Value, timeout_secs: u64) -> Value {
    let base = cfg.api_base.trim_end_matches('/');
    let url = format!("{}/bot{}/{}", base, cfg.bot_token, endpoint);
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(timeout_secs))
        .build();
    match agent.post(&url).send_json(payload.clone()) {
        Ok(resp) => resp.into_json().unwrap_or_else(|_| json!({"ok": false})),
        Err(ureq::Error::Status(_, resp)) => {
            resp.into_json().unwrap_or_else(|_| json!({"ok": false}))
        }
        Err(e) => json!({"ok": false, "description": e.to_string()}),
    }
}

fn split_chunks(text: &str, max_chars: usize) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        if cur.chars().count() >= max_chars {
            chunks.push(cur);
            cur = String::new();
        }
        cur.push(ch);
    }
    if !cur.is_empty() {
        chunks.push(cur);
    }
    chunks
}

fn send_zalo_text(cfg: &BotConfig, chat_id: &str, text: &str) -> Value {
    let mut last = json!({"ok": true});
    for chunk in split_chunks(text, 1900) {
        last = zalo_post(
            cfg,
            "sendMessage",
            &json!({"chat_id": chat_id, "text": chunk}),
            15,
        );
        if !last.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
            return last;
        }
    }
    last
}

fn register_chat_from_msg(state: &AppState, msg: &Value) -> String {
    let chat = msg.get("chat").cloned().unwrap_or_else(|| json!({}));
    let cid = chat
        .get("id")
        .or_else(|| msg.get("chat_id"))
        .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))
        .unwrap_or_default();
    if cid.is_empty() {
        return cid;
    }
    if let Ok(mut cfg) = state.load_cfg() {
        let mut known: BTreeMap<String, ChatEntry> = cfg
            .chats
            .iter()
            .map(|c| (c.id.clone(), c.clone()))
            .collect();
        if !cfg.chat_id.is_empty() && !known.contains_key(&cfg.chat_id) {
            known.insert(
                cfg.chat_id.clone(),
                ChatEntry {
                    id: cfg.chat_id.clone(),
                    name: if cfg.chat_name.is_empty() {
                        cfg.chat_id.clone()
                    } else {
                        cfg.chat_name.clone()
                    },
                    chat_type: "private".to_string(),
                },
            );
        }
        let ctype = chat
            .get("chat_type")
            .or_else(|| chat.get("type"))
            .and_then(|v| v.as_str())
            .unwrap_or(if cid.starts_with("zgr-") { "group" } else { "private" })
            .to_lowercase();
        let cname = chat
            .get("title")
            .or_else(|| chat.get("display_name"))
            .or_else(|| chat.get("username"))
            .and_then(|v| v.as_str())
            .unwrap_or(&cid)
            .to_string();
        known.insert(
            cid.clone(),
            ChatEntry {
                id: cid.clone(),
                name: cname.clone(),
                chat_type: ctype,
            },
        );
        cfg.chats = known.into_values().collect();
        if cfg.chat_id.is_empty() {
            cfg.chat_id = cid.clone();
            cfg.chat_name = cname;
        }
        let _ = state.save_cfg(&cfg);
    }
    cid
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let flat = s.replace('\n', " ");
    let mut out = String::new();
    for (i, ch) in flat.chars().enumerate() {
        if i >= max_chars {
            out.push_str("...");
            break;
        }
        out.push(ch);
    }
    out
}

fn build_deterministic_reply(query: &str, rows: &[PostRow]) -> String {
    if rows.is_empty() {
        return "Chưa tìm thấy dữ liệu trong Thu_Thap_Content_17_Page_Facebook.csv.".to_string();
    }
    let ql = query.to_lowercase();
    let total = rows.len();
    let pages: BTreeMap<&str, Vec<&PostRow>> = {
        let mut m: BTreeMap<&str, Vec<&PostRow>> = BTreeMap::new();
        for r in rows {
            m.entry(r.page.as_str()).or_default().push(r);
        }
        m
    };

    if ql == "menu" || ql == "help" || ql == "/start" || ql.contains("hướng dẫn") {
        return format!(
            "🤖 TRỢ LÝ BÁO CÁO RESEARCH 3AE ({} bài / {} Fanpage — 100% Rust)\n\
             Tôi chỉ trả lời và báo cáo dựa trên dữ liệu đã crawl trong phiên nghiên cứu này. Bạn có thể hỏi:\n\
             1️⃣ `tổng quan` — Toàn cảnh {} bài, phân hạng Tier & {} Page\n\
             2️⃣ `top 5` — Top 5 bài thắng đậm nhất theo Weighted Score\n\
             3️⃣ `ads` — Thống kê Meta Ad Library của {} thương hiệu\n\
             4️⃣ Hỏi tự nhiên bằng tiếng Việt (vd: \"So sánh Fotile với Olivo\", \"Gợi ý hook nồi chiên\", \"Báo cáo Lock&Lock\")",
            total,
            pages.len(),
            total,
            pages.len(),
            pages.len()
        );
    }

    let mut sorted: Vec<&PostRow> = rows.iter().collect();
    sorted.sort_by(|a, b| b.score.cmp(&a.score));

    if ql.contains("tổng quan") || ql.contains("tong quan") {
        let mut s_cnt = 0;
        let mut a_cnt = 0;
        let mut b_cnt = 0;
        let mut c_cnt = 0;
        for r in rows {
            if r.eval_text.starts_with("[Tier S") {
                s_cnt += 1;
            } else if r.eval_text.starts_with("[Tier A") {
                a_cnt += 1;
            } else if r.eval_text.starts_with("[Tier B") {
                b_cnt += 1;
            } else {
                c_cnt += 1;
            }
        }
        return format!(
            "📊 TỔNG QUAN RESEARCH 3AE\n\
             • Quy mô: {} bài viết từ {} Fanpage\n\
             • Phân hạng: Tier S ({}) | Tier A ({}) | Tier B ({}) | Tier C ({})\n\
             • Top 1: #{} [{}] — Score {} ({})",
            total,
            pages.len(),
            s_cnt,
            a_cnt,
            b_cnt,
            c_cnt,
            sorted[0].stt,
            sorted[0].page,
            sorted[0].score,
            truncate_chars(&sorted[0].hook, 80)
        );
    }

    let mut lines = vec![format!("🏆 TOP 5 BÀI HIỆU QUẢ NHẤT ({} bài):", total)];
    for (i, r) in sorted.iter().take(5).enumerate() {
        let link = if r.post_url.is_empty() {
            &r.page_url
        } else {
            &r.post_url
        };
        lines.push(format!(
            "{}. #{} [{}] ({}) — Score {} (R:{} C:{} S:{})\n   Hook: {}\n   Link: {}",
            i + 1,
            r.stt,
            r.page,
            r.post_type,
            r.score,
            r.reactions,
            r.comments,
            r.shares,
            truncate_chars(&r.hook, 95),
            link
        ));
    }
    lines.join("\n\n")
}

fn build_rag_context(query: &str, rows: &[PostRow]) -> String {
    let ql = query.to_lowercase();
    let total = rows.len();
    let mut by_page: BTreeMap<&str, Vec<&PostRow>> = BTreeMap::new();
    let mut tiers: BTreeMap<&str, usize> = BTreeMap::new();
    let mut types: BTreeMap<&str, usize> = BTreeMap::new();
    for r in rows {
        by_page.entry(r.page.as_str()).or_default().push(r);
        let t_lbl = if r.eval_text.starts_with("[Tier S") {
            "Tier S"
        } else if r.eval_text.starts_with("[Tier A") {
            "Tier A"
        } else if r.eval_text.starts_with("[Tier B") {
            "Tier B"
        } else {
            "Tier C"
        };
        *tiers.entry(t_lbl).or_insert(0) += 1;
        *types.entry(r.post_type.as_str()).or_insert(0) += 1;
    }

    let mut page_summaries = Vec::new();
    for (p, sub) in &by_page {
        let sum_s: i64 = sub.iter().map(|x| x.score).sum();
        let avg_s = sum_s as f64 / sub.len().max(1) as f64;
        let max_s = sub.iter().map(|x| x.score).max().unwrap_or(0);
        page_summaries.push(format!(
            "- {}: {} bài, Followers={}, Score TB={:.1}, Max={}, Ads={}",
            p,
            sub.len(),
            sub[0].followers,
            avg_s,
            max_s,
            sub[0].ads_status
        ));
    }

    let stopwords: HashSet<&str> = [
        "tìm", "cho", "xem", "các", "bài", "về", "của", "trong", "file", "báo", "cáo", "hãy",
        "phân", "tích", "so", "sánh", "với", "và", "là", "gì", "nào", "tôi", "mình", "nhé",
    ]
    .into_iter()
    .collect();
    let tokens: Vec<String> = ql
        .split_whitespace()
        .filter(|t| t.chars().count() >= 2 && !stopwords.contains(*t))
        .map(|s| s.to_string())
        .collect();

    let mut scored: Vec<(usize, i64, &PostRow)> = Vec::new();
    for r in rows {
        let blob = format!(
            "{} {} {} {} {} {} {}",
            r.page, r.post_type, r.prod_cat, r.cont_cat, r.hook_type, r.hook, r.caption
        )
        .to_lowercase();
        let hits = tokens.iter().filter(|t| blob.contains(t.as_str())).count();
        if hits > 0 {
            scored.push((hits, r.score, r));
        }
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    let mut selected: Vec<&PostRow> = scored.into_iter().take(10).map(|x| x.2).collect();
    if selected.len() < 5 {
        let mut all_sorted: Vec<&PostRow> = rows.iter().collect();
        all_sorted.sort_by(|a, b| b.score.cmp(&a.score));
        let seen: HashSet<String> = selected.iter().map(|r| r.stt.clone()).collect();
        for r in all_sorted {
            if !seen.contains(&r.stt) {
                selected.push(r);
                if selected.len() >= 10 {
                    break;
                }
            }
        }
    }

    let mut snippets = Vec::new();
    for r in selected.into_iter().take(12) {
        let link = if r.post_url.is_empty() {
            &r.page_url
        } else {
            &r.post_url
        };
        snippets.push(format!(
            "[#{}] Page: {} | Loại: {} | {} | {} | Score={} (R:{}, C:{}, S:{}, Outlier:{}, Cmt/Like:{}) | Ads: {} | Hook: {} | Caption: {} | Link: {}",
            r.stt,
            r.page,
            r.post_type,
            r.prod_cat,
            r.cont_cat,
            r.score,
            r.reactions,
            r.comments,
            r.shares,
            r.outlier,
            r.cmt_like,
            r.ads_status,
            truncate_chars(&r.hook, 120),
            truncate_chars(&r.caption, 200),
            link
        ));
    }

    format!(
        "TỔNG QUAN DỮ LIỆU ĐÃ CRAWL TRONG PHIÊN ({} bài / {} Fanpage):\n\
         - Định dạng: {:?}\n\
         - Xếp hạng: {:?}\n\n\
         TÓM TẮT {} FANPAGE:\n{}\n\n\
         CÁC BÀI VIẾT LIÊN QUAN NHẤT TỪ FILE CSV:\n{}",
        total,
        by_page.len(),
        types,
        tiers,
        by_page.len(),
        page_summaries.join("\n"),
        snippets.join("\n")
    )
}

fn ask_llm_research(state: &AppState, chat_id: &str, user_text: &str, rows: &[PostRow]) -> Option<String> {
    let cfg = state.load_cfg().ok()?;
    let base_url = cfg.llm_base_url.trim_end_matches('/');
    if base_url.is_empty() || cfg.llm_api_key.is_empty() {
        return None;
    }

    let rag_ctx = build_rag_context(user_text, rows);
    let system_prompt = format!(
        "Bạn là Trợ lý Báo cáo Research 3AE trong Group Zalo.\n\
         QUY TẮC BẮT BUỘC:\n\
         1. CHỈ được trả lời, phân tích, so sánh và viết content dựa trên dữ liệu đã crawl từ {} bài viết trong ngữ cảnh dưới đây.\n\
         2. Tuyệt đối KHÔNG bịa đặt số liệu hay thông tin ngoài dữ liệu cung cấp. Khi trích dẫn bài viết, luôn nêu rõ #STT, Tên Page, Weighted Score và Link (nếu có).\n\
         3. Nếu người dùng hỏi chuyện ngoài lề hoàn toàn không liên quan đến dữ liệu research gia dụng / {} bài viết (vd: thời tiết, bóng đá, chứng khoán, code...), hãy từ chối lịch sự trong 2 câu và mời hỏi về dữ liệu nghiên cứu.\n\
         4. Trả lời bằng tiếng Việt súc tích, rõ ràng, trình bày đẹp cho khung chat Zalo (không dùng bảng Markdown phức tạp).\n\n{}",
        rows.len(),
        rows.len(),
        rag_ctx
    );

    let mut messages = vec![json!({"role": "system", "content": system_prompt})];
    {
        let hist = state.history.lock().unwrap();
        if let Some(turns) = hist.get(chat_id) {
            let start = turns.len().saturating_sub(4);
            for (u, a) in &turns[start..] {
                messages.push(json!({"role": "user", "content": u}));
                messages.push(json!({"role": "assistant", "content": a}));
            }
        }
    }
    messages.push(json!({"role": "user", "content": user_text}));

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(35))
        .build();

    for model in [&cfg.llm_model, &cfg.llm_fallback_model] {
        if model.trim().is_empty() {
            continue;
        }
        let body = json!({
            "model": model,
            "messages": messages,
            "max_tokens": 1800,
            "temperature": 0.3
        });
        let resp = agent
            .post(&format!("{}/chat/completions", base_url))
            .set("Content-Type", "application/json")
            .set("Authorization", &format!("Bearer {}", cfg.llm_api_key))
            .send_json(body);

        if let Ok(r) = resp {
            if let Ok(v) = r.into_json::<Value>() {
                if let Some(content) = v["choices"][0]["message"]["content"].as_str() {
                    let trimmed = content.trim();
                    if !trimmed.is_empty() {
                        let mut hist = state.history.lock().unwrap();
                        hist.entry(chat_id.to_string())
                            .or_default()
                            .push((user_text.to_string(), trimmed.to_string()));
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
    }
    None
}

fn strip_bot_mention(text: &str) -> String {
    let mut t = text.trim().to_string();
    for prefix in ["@bot.HuvkmlNI", "@Bot cuối cùng", "@bot cuối cùng"] {
        if t.to_lowercase().starts_with(&prefix.to_lowercase()) {
            t = t[prefix.len()..].trim().to_string();
        }
    }
    t
}

fn zalo_polling_loop(state: Arc<AppState>) {
    state.log("Started 100% Rust Zalo Bot interactive polling loop (LLM + 314-post research).");
    loop {
        if let Ok(cfg) = state.load_cfg() {
            let res = zalo_get(&cfg, "getUpdates?timeout=20", 28);
            if res.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                let updates: Vec<Value> = match res.get("result") {
                    Some(Value::Array(arr)) => arr.clone(),
                    Some(v @ Value::Object(_)) => vec![v.clone()],
                    _ => Vec::new(),
                };
                for upd in updates {
                    let msg = upd.get("message").unwrap_or(&upd);
                    let mid = msg
                        .get("message_id")
                        .or_else(|| upd.get("update_id"))
                        .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))
                        .unwrap_or_default();
                    if !mid.is_empty() {
                        let mut seen = state.seen_msgs.lock().unwrap();
                        if seen.contains(&mid) {
                            continue;
                        }
                        seen.insert(mid);
                    }
                    let is_bot = msg
                        .get("from")
                        .and_then(|f| f.get("is_bot"))
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    if is_bot {
                        continue;
                    }
                    let cid = register_chat_from_msg(&state, msg);
                    let raw_text = msg.get("text").and_then(|v| v.as_str()).unwrap_or("");
                    let clean_text = strip_bot_mention(raw_text);
                    if !cid.is_empty() && !clean_text.is_empty() {
                        let rows = state.load_rows();
                        let ql = clean_text.to_lowercase();
                        let reply = if ql == "menu" || ql == "help" || ql == "/start" {
                            build_deterministic_reply(&clean_text, &rows)
                        } else {
                            ask_llm_research(&state, &cid, &clean_text, &rows)
                                .unwrap_or_else(|| build_deterministic_reply(&clean_text, &rows))
                        };
                        if let Ok(latest_cfg) = state.load_cfg() {
                            let _ = send_zalo_text(&latest_cfg, &cid, &reply);
                        }
                    }
                }
            }
        }
        thread::sleep(Duration::from_millis(500));
    }
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "csv" => "text/csv; charset=utf-8",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _ => "application/octet-stream",
    }
}

fn json_response(status: u16, val: &Value) -> Response<std::io::Cursor<Vec<u8>>> {
    let bytes = serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec());
    let mut resp = Response::from_data(bytes).with_status_code(StatusCode(status));
    resp.add_header(Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap());
    resp.add_header(Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap());
    resp
}

fn handle_request(mut req: tiny_http::Request, state: Arc<AppState>) {
    let method = req.method().clone();
    let url = req.url().split('?').next().unwrap_or("/").to_string();

    if method == Method::Options {
        let mut resp = Response::empty(StatusCode(204));
        resp.add_header(Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap());
        resp.add_header(Header::from_bytes("Access-Control-Allow-Methods", "GET, POST, OPTIONS").unwrap());
        resp.add_header(Header::from_bytes("Access-Control-Allow-Headers", "Content-Type").unwrap());
        let _ = req.respond(resp);
        return;
    }

    if method == Method::Get && url == "/api/zalo/status" {
        let Ok(cfg) = state.load_cfg() else {
            let _ = req.respond(json_response(500, &json!({"ok": false, "description": "Missing config"})));
            return;
        };
        let me = zalo_get(&cfg, "getMe", 6);
        let ok = me.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
        let dname = me["result"]["display_name"]
            .as_str()
            .unwrap_or(&cfg.display_name);
        let _ = req.respond(json_response(
            200,
            &json!({
                "ok": ok,
                "engine": "Rust 100% Native",
                "bot_id": cfg.bot_id,
                "account_name": cfg.account_name,
                "display_name": dname,
                "chat_id": cfg.chat_id,
                "chat_name": cfg.chat_name,
                "chats": cfg.chats,
                "llm_enabled": !cfg.llm_api_key.is_empty(),
                "me": me
            }),
        ));
        return;
    }

fn current_ymd() -> (i64, i64, i64) {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // Howard Hinnant civil-from-days algorithm
    let z = (secs / 86400) + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let yr = y + if m <= 2 { 1 } else { 0 };
    (yr, m, d)
}

fn is_active_ad(ads_status: &str, post_type: &str) -> bool {
    let s = ads_status.trim().to_lowercase();
    let pt = post_type.trim().to_lowercase();
    if pt.starts_with("ads") {
        return true;
    }
    if s.is_empty() || s.contains("không") || s.contains("chưa") || s == "organic" || s == "no" {
        return false;
    }
    s.contains("đang chạy") || s.contains("chạy ads") || s.contains("active") || s.contains("có")
}

fn compute_ad_days(date_str: &str, ads_status: &str, post_type: &str) -> i64 {
    if !is_active_ad(ads_status, post_type) {
        return 0;
    }
    let parts: Vec<i64> = date_str
        .split('/')
        .filter_map(|p| p.trim().parse::<i64>().ok())
        .collect();
    let (cy, cm, cd) = current_ymd();
    let cur_approx = cy * 365 + cm * 30 + cd;
    let start_approx = match parts.as_slice() {
        [d, m, y] if *y >= 2020 => y * 365 + m * 30 + d,
        [m, y] if *y >= 2020 => y * 365 + m * 30 + 15,
        _ => return 1,
    };
    (cur_approx - start_approx).max(1)
}

    if method == Method::Get && url == "/api/posts" {
        let rows = state.load_rows();
        let media_dir = state.base_dir.join("media_cache");
        let items: Vec<Value> = rows
            .iter()
            .map(|r| {
                let mut thumb = String::new();
                for ext in ["jpg", "png", "webp", "jpeg"] {
                    let fname = format!("stt_{}_1.{}", r.stt, ext);
                    if media_dir.join(&fname).is_file() {
                        thumb = format!("/media_cache/{}", fname);
                        break;
                    }
                }
                let ad_days = compute_ad_days(&r.date, &r.ads_status, &r.post_type);
                let cmt_num = r.comments.replace(',', "").trim().parse::<i64>().unwrap_or(0);
                let active_ad = is_active_ad(&r.ads_status, &r.post_type);
                let is_winning_ad = active_ad && (ad_days >= 14 || cmt_num >= 50 || r.score >= 150);
                json!({
                    "stt": r.stt,
                    "page": r.page,
                    "page_url": r.page_url,
                    "date": r.date,
                    "type": r.post_type,
                    "score": r.score,
                    "reactions": r.reactions,
                    "comments": r.comments,
                    "shares": r.shares,
                    "hook": r.hook,
                    "caption": r.caption,
                    "cta": r.cta,
                    "post_url": r.post_url,
                    "prod_cat": r.prod_cat,
                    "cont_cat": r.cont_cat,
                    "video_url": r.video_url,
                    "followers": r.followers,
                    "er": r.er_str,
                    "outlier": r.outlier,
                    "cmt_like": r.cmt_like,
                    "hook_type": r.hook_type,
                    "ads_status": r.ads_status,
                    "eval_text": r.eval_text,
                    "thumb_url": thumb,
                    "ad_days": ad_days,
                    "is_winning_ad": is_winning_ad
                })
            })
            .collect();
        let _ = req.respond(json_response(200, &json!({"total": items.len(), "posts": items})));
        return;
    }

    if method == Method::Post && url == "/api/ai/ask" {
        let mut body_str = String::new();
        let _ = req.as_reader().read_to_string(&mut body_str);
        let body: Value = serde_json::from_str(&body_str).unwrap_or_else(|_| json!({}));
        let question = body["question"].as_str().unwrap_or("").trim().to_string();
        if question.is_empty() {
            let _ = req.respond(json_response(400, &json!({"ok": false, "description": "Câu hỏi trống."})));
            return;
        }
        let session_id = body["session_id"].as_str().unwrap_or("web-dashboard").trim();
        let rows = state.load_rows();
        let cfg = state.load_cfg().ok();
        let model_name = cfg.as_ref().map(|c| c.llm_model.clone()).unwrap_or_default();
        if let Some(answer) = ask_llm_research(&state, session_id, &question, &rows) {
            let _ = req.respond(json_response(200, &json!({
                "ok": true,
                "answer": answer,
                "model": model_name,
                "fallback": false
            })));
        } else {
            let fallback = build_deterministic_reply(&question, &rows);
            let _ = req.respond(json_response(200, &json!({
                "ok": true,
                "answer": fallback,
                "model": "deterministic",
                "fallback": true
            })));
        }
        return;
    }

    if method == Method::Post && (url == "/api/zalo/set-chat" || url == "/api/zalo/send") {
        let mut body_str = String::new();
        let _ = req.as_reader().read_to_string(&mut body_str);
        let body: Value = serde_json::from_str(&body_str).unwrap_or_else(|_| json!({}));

        let Ok(mut cfg) = state.load_cfg() else {
            let _ = req.respond(json_response(500, &json!({"ok": false, "description": "Missing config"})));
            return;
        };

        if url == "/api/zalo/set-chat" {
            let cid = body["chat_id"].as_str().unwrap_or("").trim().to_string();
            if !cid.is_empty() {
                let cname = body["chat_name"].as_str().unwrap_or(&cid).to_string();
                cfg.chat_id = cid.clone();
                cfg.chat_name = cname.clone();
                if !cfg.chats.iter().any(|c| c.id == cid) {
                    cfg.chats.push(ChatEntry {
                        id: cid,
                        name: cname,
                        chat_type: "group".to_string(),
                    });
                }
                let _ = state.save_cfg(&cfg);
            }
            let _ = req.respond(json_response(
                200,
                &json!({"ok": !cfg.chat_id.is_empty(), "chat_id": cfg.chat_id, "chats": cfg.chats}),
            ));
            return;
        }

        // /api/zalo/send
        let target = body["chat_id"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&cfg.chat_id)
            .trim()
            .to_string();
        if target.is_empty() {
            let _ = req.respond(json_response(400, &json!({"ok": false, "need_chat_id": true, "description": "Chưa có Chat ID."})));
            return;
        }
        let text = body["text"].as_str().unwrap_or("").trim();
        if text.is_empty() {
            let _ = req.respond(json_response(400, &json!({"ok": false, "description": "Nội dung tin nhắn trống."})));
            return;
        }
        let targets: Vec<String> = if target == "ALL" {
            let list: Vec<String> = cfg.chats.iter().map(|c| c.id.clone()).collect();
            if list.is_empty() { vec![cfg.chat_id.clone()] } else { list }
        } else {
            vec![target]
        };

        let mut last = json!({"ok": true});
        for cid in &targets {
            last = send_zalo_text(&cfg, cid, text);
            if !last.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                let _ = req.respond(json_response(400, &last));
                return;
            }
        }
        let _ = req.respond(json_response(200, &json!({"ok": true, "chat_ids": targets, "result": last})));
        return;
    }

    // Static file serving (with / -> web/index.html, fallback Bao_Cao_Visual_227_Bai.html)
    let rel = if url == "/" {
        if state.base_dir.join("web").join("index.html").is_file() {
            "web/index.html"
        } else {
            "Bao_Cao_Visual_227_Bai.html"
        }
    } else {
        url.trim_start_matches('/')
    };
    let clean_rel = rel.replace('\\', "/");
    if clean_rel.contains("..") || clean_rel.contains("zalo_bot_config") {
        let _ = req.respond(Response::from_string("Forbidden").with_status_code(StatusCode(403)));
        return;
    }
    let mut file_path = state.base_dir.join(&clean_rel);
    if !file_path.is_file() {
        let web_fallback = state.base_dir.join("web").join(&clean_rel);
        if web_fallback.is_file() {
            file_path = web_fallback;
        } else if file_path.is_dir() && file_path.join("index.html").is_file() {
            file_path = file_path.join("index.html");
        }
    }
    if file_path.is_file() {
        if let Ok(bytes) = fs::read(&file_path) {
            let mime = mime_for_path(&file_path);
            let mut resp = Response::from_data(bytes).with_status_code(StatusCode(200));
            resp.add_header(Header::from_bytes("Content-Type", mime).unwrap());
            let _ = req.respond(resp);
            return;
        }
    }
    let _ = req.respond(Response::from_string("Not Found").with_status_code(StatusCode(404)));
}

fn main() {
    let base_dir = resolve_base_dir();
    let state = Arc::new(AppState {
        config_path: base_dir.join("automation").join("zalo_bot_config.json"),
        csv_path: base_dir.join("Thu_Thap_Content_17_Page_Facebook.csv"),
        log_path: base_dir.join("automation").join("rust_server.log"),
        base_dir: base_dir.clone(),
        cfg_lock: Mutex::new(()),
        history: Mutex::new(HashMap::new()),
        seen_msgs: Mutex::new(HashSet::new()),
    });

    state.log(&format!(
        "3AE Research Hub (100% Rust) starting in {:?} on 0.0.0.0:{}",
        state.base_dir, PORT
    ));

    let poll_state = Arc::clone(&state);
    thread::spawn(move || zalo_polling_loop(poll_state));

    let server = Server::http(format!("0.0.0.0:{}", PORT))
        .expect("Failed to bind port 8799 — ensure no Python server is using port 8799");

    for request in server.incoming_requests() {
        let st = Arc::clone(&state);
        thread::spawn(move || handle_request(request, st));
    }
}
