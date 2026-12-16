export const dashboardPageHtml = String.raw\`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#08090b">
<title>Dashboard · OPENXXX</title>
<style>
:root{color-scheme:dark;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#08090b;color:#f5f5f5}
*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#08090b}
body{min-height:100svh}.shell{width:100%;max-width:760px;min-height:100svh;margin:auto;padding:env(safe-area-inset-top) 18px env(safe-area-inset-bottom);background:radial-gradient(ellipse at 50% 0,rgba(255,255,255,.07),transparent 38%),#08090b}
header{height:68px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #303238}
.brand{font-size:15px;font-weight:850;letter-spacing:.06em}.brand span{color:#8e929b;font-weight:500}
button{height:42px;padding:0 15px;border:1px solid #777c86;border-radius:0;background:#101115;color:#f5f5f5;font:600 12px inherit;cursor:pointer}
main{padding:38px 0}.eyebrow{font-size:11px;letter-spacing:.16em;color:#8e929b;text-transform:uppercase}
h1{font-size:28px;letter-spacing:-.04em;margin:10px 0 8px}.muted{color:#969aa3;font-size:13px;line-height:1.6}
.panel{border:1px solid #353941;background:linear-gradient(145deg,#14161a,#0c0d10);padding:20px;margin-top:26px}
.panel h2{font-size:14px;margin:0 0 18px}.row{display:flex;justify-content:space-between;gap:16px;padding:13px 0;border-top:1px solid #292c32;font-size:12px}
.row span:first-child{color:#999da6}.value{max-width:65%;overflow-wrap:anywhere;text-align:right;color:#e6e7ea}
.status{display:inline-flex;align-items:center;gap:7px;color:#a8e0b8}.dot{width:7px;height:7px;background:#71d394;border-radius:50%}
.notice{margin-top:24px;color:#f0c879;font-size:12px;line-height:1.5}
@media(min-width:600px){main{padding-top:58px}.panel{padding:26px}}
</style>
</head>
<body><div class="shell">
<header><div class="brand">OPENXXX <span>/ CONTROL</span></div><button id="signout" type="button">ĐĂNG XUẤT</button></header>
<main>
<div class="eyebrow">Sandbox workspace</div>
<h1>Dashboard</h1>
<p class="muted">Tổng quan tài khoản và trạng thái phiên đăng nhập.</p>
<section class="panel" aria-labelledby="account-title">
<h2 id="account-title">Tài khoản</h2>
<div class="row"><span>Trạng thái</span><span class="value status"><i class="dot"></i><span id="auth-status">Đang xác minh…</span></span></div>
<div class="row"><span>Email</span><span class="value" id="user-email">—</span></div>
<div class="row"><span>User ID</span><span class="value" id="user-id">—</span></div>
<div class="row"><span>Phương thức</span><span class="value" id="provider">—</span></div>
</section>
<p class="notice" id="notice" role="status" aria-live="polite"></p>
</main></div>
<script type="module">
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url = "__SUPABASE_URL__";
const key = "__SUPABASE_PUBLISHABLE_KEY__";
const status = document.getElementById("auth-status");
const notice = document.getElementById("notice");
const email = document.getElementById("user-email");
const userId = document.getElementById("user-id");
const provider = document.getElementById("provider");
const signout = document.getElementById("signout");
if (!url || !key) {
  status.textContent = "Chưa cấu hình";
  notice.textContent = "Supabase Auth chưa được cấu hình.";
  signout.disabled = true;
} else {
  const storage = {
    getItem: (name) => localStorage.getItem(name) ?? sessionStorage.getItem(name),
    setItem: (name, value) => {
      if (localStorage.getItem(name) !== null) localStorage.setItem(name, value);
      else sessionStorage.setItem(name, value);
    },
    removeItem: (name) => { localStorage.removeItem(name); sessionStorage.removeItem(name); }
  };
  const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage } });
  let leaving = false;
  const showUser = (user) => {
    status.textContent = "Đã xác thực";
    email.textContent = user.email || "Email chưa được cung cấp";
    userId.textContent = user.id;
    provider.textContent = user.app_metadata?.provider || user.app_metadata?.providers?.join(", ") || "Không xác định";
    notice.textContent = "";
  };
  const requireLogin = () => {
    if (leaving) return;
    status.textContent = "Chưa đăng nhập";
    notice.textContent = "Phiên không hợp lệ hoặc đã hết hạn. Đang quay về đăng nhập…";
    location.replace("/auth?next=%2Fdashboard");
  };
  const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) requireLogin();
    else if (session.user) showUser(session.user);
  });
  signout.addEventListener("click", async () => {
    signout.disabled = true;
    notice.textContent = "Đang đăng xuất…";
    const { error } = await supabase.auth.signOut();
    if (error) {
      notice.textContent = "Không thể đăng xuất: " + error.message;
      signout.disabled = false;
      return;
    }
    leaving = true;
    location.replace("/auth");
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) requireLogin();
  else showUser(data.user);
  window.addEventListener("pagehide", () => listener.subscription.unsubscribe(), { once: true });
}
</script>
</body></html>\`;
