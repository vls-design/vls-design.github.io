/* VLS — 밝게/어둡게 테마 토글
   <head> 에서 일반 <script> 로 불러야 화면이 깜빡이지 않습니다:
     <link rel="stylesheet" href="theme.css">
     <script src="js/vls-theme.js"></script>
   저장한 선택(localStorage 'vls-theme')이 없으면 기기 설정을 따릅니다.
   토글 버튼은 header .util 맨 앞에 붙고, vls-auth.js 가 .util 을 다시 그려도 다시 붙습니다. */
(function () {
  var KEY = 'vls-theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function current() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }

  function apply(t) {
    root.setAttribute('data-theme', t);
    var btns = document.querySelectorAll('.theme-tg');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
      btns[i].title = t === 'dark' ? '밝게 보기' : '어둡게 보기';
      btns[i].setAttribute('aria-label', btns[i].title);
    }
  }

  apply(saved() || (mq && mq.matches ? 'dark' : 'light'));

  // 기기 설정이 바뀌면, 직접 고른 적이 없을 때만 따라갑니다.
  if (mq) {
    var onChange = function (e) { if (!saved()) apply(e.matches ? 'dark' : 'light'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }

  function toggle() {
    var t = current() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, t); } catch (e) {}
    apply(t);
  }

  var ICONS =
    '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>' +
    '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.2M12 19.8V22M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2 12h2.2M19.8 12H22M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/></svg>';

  function makeBtn() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme-tg';
    b.innerHTML = ICONS;
    b.addEventListener('click', toggle);
    return b;
  }

  function ensure(util) {
    if (!util.querySelector(':scope > .theme-tg')) {
      util.insertBefore(makeBtn(), util.firstChild);
      apply(current());
    }
  }

  function mount() {
    var util = document.querySelector('header .util');
    if (!util) return;
    ensure(util);
    // vls-auth.js 의 renderNav 가 innerHTML 을 바꾸면 버튼을 다시 붙입니다.
    new MutationObserver(function () { ensure(util); }).observe(util, { childList: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  window.vlsTheme = { toggle: toggle, set: function (t) { try { localStorage.setItem(KEY, t); } catch (e) {} apply(t); }, get: current };
})();
