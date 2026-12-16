export const authPageHtml = String.raw`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#08090b">
<title>Đăng nhập · OPENXXX</title>
<style>
:root{color-scheme:dark;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#08090b;color:#f5f5f5;font-synthesis:none}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:#08090b}
body{min-height:100svh;display:flex;justify-content:center}
button,input{font:inherit}
.shell{width:100%;max-width:430px;min-height:100svh;display:flex;flex-direction:column;padding:env(safe-area-inset-top) 16px env(safe-area-inset-bottom);background:radial-gradient(ellipse at 50% 10%,rgba(255,255,255,.075),transparent 42%),#08090b}
.status{height:28px;display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:650;letter-spacing:.02em;padding:0 4px}
.status-right{display:flex;gap:8px;align-items:center}
.back{margin-top:10px;width:40px;height:40px;border:1px solid #303238;background:transparent;color:#eee;display:grid;place-items:center;cursor:pointer}
main{width:100%;max-width:390px;margin:clamp(26px,7vh,58px) auto 0;flex:1}
.brand{display:flex;align-items:center;flex-direction:column;margin-bottom:34px}
.logo{width:58px;height:58px;border:1px solid #555961;display:grid;place-items:center;font-size:17px;font-weight:850;letter-spacing:-.08em;background:linear-gradient(145deg,#24262b,#0b0c0e);box-shadow:0 10px 35px #0008}
h1{font-size:23px;line-height:1.2;letter-spacing:-.035em;margin:18px 0 0;font-weight:720;text-align:center}
.sub{font-size:13px;color:#92959d;margin:8px 0 0;text-align:center}
.field{margin:0 0 19px}
label{display:block;font-size:13px;font-weight:600;color:#dedfe2;margin-bottom:9px}
.input-wrap{height:48px;display:flex;align-items:center;border:1px solid #35383f;background:#101115;transition:border-color .15s}
.input-wrap:focus-within{border-color:#aeb2bb}
input[type=email],input[type=password],input[type=text]{width:100%;min-width:0;height:100%;padding:0 13px;border:0;outline:0;background:transparent;color:#f6f6f7;font-size:14px}
input::placeholder{color:#666a73}
.reveal{height:100%;width:48px;flex:none;border:0;background:transparent;color:#aeb2bb;cursor:pointer}
.options{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:2px 0 22px;font-size:12px}
.remember{display:flex;align-items:center;gap:8px;color:#b9bbc1;margin:0;font-weight:450}
.remember input{width:15px;height:15px;accent-color:#f4f4f5}
a{color:#e4e5e8;text-decoration:none}
a:hover{text-decoration:underline}
.primary,.social{height:48px;width:100%;border:1px solid #e7e8eb;display:flex;align-items:center;justify-content:center;gap:11px;font-size:13px;font-weight:750;letter-spacing:.035em;cursor:pointer}
.primary{background:#f1f2f4;color:#090a0c}
.primary:active,.social:active{transform:translateY(1px)}
.separator{display:flex;align-items:center;gap:13px;margin:25px 0 18px;color:#777b84;font-size:11px;white-space:nowrap}
.separator:before,.separator:after{content:"";height:1px;background:#292c32;flex:1}
.social{background:#0e0f12;border-color:#363941;color:#e8e9ec;font-weight:600;letter-spacing:0;margin-bottom:13px}
.social-mark{width:19px;height:19px;display:grid;place-items:center;font-size:15px;font-weight:800}
.github-mark{font-size:17px}
.notice{min-height:18px;margin:12px 0 0;text-align:center;color:#f0c879;font-size:11px;line-height:1.5}
.signup{text-align:center;margin:24px 0 22px;color:#8f929a;font-size:12px}
.signup a{font-weight:700;margin-left:4px}
.home-indicator{height:22px;display:flex;align-items:center;justify-content:center}
.home-indicator:after{content:"";width:108px;height:4px;background:#eee;border-radius:10px;opacity:.8}
@media(min-height:760px){main{margin-top:clamp(50px,10vh,86px)}}
@media(max-height:650px){main{margin-top:18px}.brand{margin-bottom:22px}.signup{margin:16px 0}}
</style>
</head>
<body>
<div class="shell">
  <div class="status" aria-label="Thanh trạng thái"><span>9:41</span><span class="status-right"><span>●●●</span><span>WiFi</span><span>100% ▰</span></span></div>
  <button class="back" type="button" aria-label="Quay lại" onclick="history.length>1?history.back():location.assign('/')">←</button>
  <main>
    <header class="brand">
      <div class="logo" aria-label="OPENXXX">OX</div>
      <h1>Đăng nhập tài khoản</h1>
      <p class="sub">Tiếp tục trải nghiệm của bạn</p>
    </header>
    <form id="login-form" novalidate>
      <div class="field">
        <label for="email">Email / Gmail</label>
        <div class="input-wrap"><input id="email" name="email" type="email" autocomplete="username" placeholder="nhap_gmail@gmail.com" required></div>
      </div>
      <div class="field">
        <label for="password">Mật khẩu</label>
        <div class="input-wrap">
          <input id="password" name="password" type="password" autocomplete="current-password" placeholder="Nhập mật khẩu" required>
          <button class="reveal" id="toggle-password" type="button" aria-label="Hiện mật khẩu" aria-pressed="false">◉</button>
        </div>
      </div>
      <div class="options">
        <label class="remember"><input type="checkbox" name="remember"> Ghi nhớ</label>
        <a href="/auth/forgot-password">Quên mật khẩu?</a>
      </div>
      <button class="primary" type="submit">ĐĂNG NHẬP</button>
    </form>
    <div class="separator">Hoặc tiếp tục với</div>
    <button class="social" type="button" data-provider="Google"><span class="social-mark">G</span>Tiếp tục với Google</button>
    <button class="social" type="button" data-provider="GitHub"><span class="social-mark github-mark">GH</span>Tiếp tục với GitHub</button>
    <p class="notice" id="notice" role="status" aria-live="polite"></p>
    <p class="signup">Chưa có tài khoản? <a href="/auth/register">Đăng ký</a></p>
  </main>
  <div class="home-indicator" aria-hidden="true"></div>
</div>
<script type="module">
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const SUPABASE_URL = "__SUPABASE_URL__";
const SUPABASE_PUBLISHABLE_KEY = "__SUPABASE_PUBLISHABLE_KEY__";
const notice = document.getElementById("notice");
const form = document.getElementById("login-form");
const password = document.getElementById("password");
const reveal = document.getElementById("toggle-password");
const submit = form.querySelector('[type="submit"]');
const remember = form.elements.remember;
const email = document.getElementById("email");
const setNotice = (message, kind = "info") => {
  notice.textContent = message;
  notice.style.color = kind === "error" ? "#ff9b9b" : kind === "success" ? "#9fe0b2" : "#f0c879";
};
reveal.addEventListener("click", () => {
  const show = password.type === "password";
  password.type = show ? "text" : "password";
  reveal.setAttribute("aria-pressed", String(show));
  reveal.setAttribute("aria-label", show ? "Ẩn mật khẩu" : "Hiện mật khẩu");
});
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  setNotice("Supabase Auth chưa được cấu hình trên môi trường này.", "error");
} else {
  const storage = {
    getItem: (key) => localStorage.getItem(key) ?? sessionStorage.getItem(key),
    setItem: (key, value) => {
      const target = remember.checked ? localStorage : sessionStorage;
      const other = remember.checked ? sessionStorage : localStorage;
      other.removeItem(key);
      target.setItem(key, value);
    },
    removeItem: (key) => { localStorage.removeItem(key); sessionStorage.removeItem(key); }
  };
  const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage }
  });
  const setBusy = (busy) => { submit.disabled = busy; submit.textContent = busy ? "ĐANG XỬ LÝ…" : "ĐĂNG NHẬP"; };
  const showSignedIn = (user) => {
    if (!user) return;
    setNotice("Đã xác minh phiên đăng nhập: " + (user.email || "tài khoản") + ".", "success");
    submit.textContent = "ĐÃ ĐĂNG NHẬP";
  };
  const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      setNotice("Bạn đã đăng xuất.");
      submit.disabled = false;
      submit.textContent = "ĐĂNG NHẬP";
    } else if (event === "PASSWORD_RECOVERY") {
      setNotice("Đặt mật khẩu mới sau khi xác minh email.", "success");
      password.autocomplete = "new-password";
    } else if (session && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION")) {
      showSignedIn(session.user);
    }
  });
  window.addEventListener("pagehide", () => authListener.subscription.unsubscribe(), { once: true });
  const { data: current, error: sessionError } = await supabase.auth.getUser();
  if (current?.user) { showSignedIn(current.user); location.replace("/dashboard"); }
  else if (sessionError && sessionError.name !== "AuthSessionMissingError") setNotice("Không thể xác minh phiên hiện tại. Hãy đăng nhập lại.", "error");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const emailValue = email.value.trim();
    const passwordValue = password.value;
    if (!emailValue || !passwordValue) { setNotice("Nhập email và mật khẩu.", "error"); return; }
    setBusy(true);
    try {
      if (new URLSearchParams(location.search).get("mode") === "recovery") {
        const { error } = await supabase.auth.updateUser({ password: passwordValue });
        if (error) throw error;
        setNotice("Mật khẩu đã được cập nhật.", "success");
        history.replaceState({}, "", "/auth");
        submit.textContent = "ĐĂNG NHẬP";
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email: emailValue, password: passwordValue });
      if (error) throw error;
      const { data: verified, error: verifyError } = await supabase.auth.getUser(data.session?.access_token);
      if (verifyError || !verified.user) throw verifyError || new Error("SESSION_NOT_VERIFIED");
      showSignedIn(verified.user);
      location.assign("/dashboard");
    } catch (error) {
      setNotice(error?.message || "Đăng nhập không thành công.", "error");
    } finally {
      submit.disabled = false;
      if (submit.textContent === "ĐANG XỬ LÝ…") submit.textContent = "ĐĂNG NHẬP";
    }
  });

  document.querySelectorAll("[data-provider]").forEach((button) => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const provider = button.dataset.provider.toLowerCase();
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: window.location.origin + "/auth?next=%2Fdashboard" }
      });
      if (error) throw error;
    } catch (error) {
      setNotice(error?.message || "Không thể bắt đầu OAuth.", "error");
      button.disabled = false;
    }
  }));

  document.querySelector('a[href="/auth/forgot-password"]').addEventListener("click", async (event) => {
    event.preventDefault();
    const emailValue = email.value.trim();
    if (!emailValue) { setNotice("Nhập email trước để nhận liên kết đặt lại mật khẩu.", "error"); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(emailValue, {
      redirectTo: window.location.origin + "/auth?mode=recovery"
    });
    setNotice(error ? error.message : "Nếu email hợp lệ, liên kết đặt lại mật khẩu đã được gửi.", error ? "error" : "success");
  });

  document.querySelector('a[href="/auth/register"]').addEventListener("click", async (event) => {
    event.preventDefault();
    const emailValue = email.value.trim();
    const passwordValue = password.value;
    if (!emailValue || passwordValue.length < 8) {
      setNotice("Nhập email và mật khẩu tối thiểu 8 ký tự để đăng ký.", "error"); return;
    }
    const { data, error } = await supabase.auth.signUp({
      email: emailValue, password: passwordValue,
      options: { emailRedirectTo: window.location.origin + "/auth" }
    });
    setNotice(error ? error.message : (data.session ? "Đăng ký thành công." : "Kiểm tra email để xác nhận tài khoản."), error ? "error" : "success");
  });

  if (new URLSearchParams(location.search).get("mode") === "recovery") {
    submit.textContent = "CẬP NHẬT MẬT KHẨU";
    password.autocomplete = "new-password";
    password.placeholder = "Nhập mật khẩu mới";
  }
}
</script>
</body>
</html>`;
