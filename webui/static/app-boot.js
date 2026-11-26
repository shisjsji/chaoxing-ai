/* 启动初始化 */

/* 侧栏底部的账号标签：以实际登录态为准。
   以前只显示 config.ini 里的手机号，换账号后永远显示旧号，
   用户看到的就是「已经切了账号，界面上还是之前那个」。
   config 里的 username 只在没登录时当兜底提示。 */
window.refreshAccountTag = async function () {
  const el = $('nav-account');
  if (!el) return;
  try {
    const r = await fetch('/api/login/who');
    const d = await r.json();
    if (d.ok) {
      el.textContent = d.name ? ('已登录 · ' + d.name) : '已登录';
      el.title = d.uid ? ('uid ' + d.uid) : '';
      el.classList.add('ok');
      return;
    }
  } catch (e) {}
  el.classList.remove('ok');
  el.title = '还没登录：到考试页点「登录学习通」';
  el.textContent = '未登录';
};

/* ---------- 初始化 ---------- */
(async function init() {
  try {
    const r = await fetch('/api/config');
    const c = await r.json();
    if (c.username) { $('username').value = c.username; $('nav-account').textContent = c.username; }
    if (c.speed) $('speed').value = c.speed;
    if (c.jobs) $('jobs').value = c.jobs;
    if (c.endpoint) $('endpoint').value = c.endpoint;
    if (c.notopen_action) $('notopen_action').value = c.notopen_action;
    if (c.min_interval !== undefined) $('min_interval').value = c.min_interval;
    if (c.target_accuracy !== undefined) {
      $('target_accuracy').value = c.target_accuracy;
      $('acc-val').textContent = Math.round(c.target_accuracy) + '%';
    }
    if (c.exam_answer_gap !== undefined) $('exam_answer_gap').value = c.exam_answer_gap;
    if (c.exam_conf_gate !== undefined) $('exam_conf_gate').value = c.exam_conf_gate;
    if (c.reasoning_effort) $('reasoning_effort').value = c.reasoning_effort;
    $('submit').checked = c.submit !== false;
    $('work_redo_enabled').checked = !!c.work_redo_enabled;
    if (c.model) {
      const o = document.createElement('option');
      o.value = c.model; o.textContent = c.model;
      $('model').innerHTML = ''; $('model').appendChild(o);
    }
    if (c.vision_model) {
      const o = document.createElement('option');
      o.value = c.vision_model; o.textContent = c.vision_model;
      $('vision_model').appendChild(o);
      $('vision_model').value = c.vision_model;
    }
    savedCourseIds = (c.course_list || []).map(String);
    if (c.has_key) $('api_key').placeholder = '已保存（尾号 ' + c.api_key_tail + '），留空沿用';
    if (c.password_saved) $('password').placeholder = '已保存，留空沿用';
    if (c.search_url) $('search_url').value = c.search_url;
    if (c.search_key_saved) $('search_key').placeholder = '已保存，留空沿用';
    if (c.search_enabled === false) $('search_enabled').checked = false;
    if (c.agent_url) $('agent_url').value = c.agent_url;
    if (c.agent_model) $('agent_model').value = c.agent_model;
    if (c.agent_key_saved) $('agent_key').placeholder = '已保存，留空沿用';
    if (c.version) {
      $('ver-current').textContent = c.version;
      $('nav-version').textContent = 'v' + c.version;
      const aboutVer = $('about-version');
      if (aboutVer) aboutVer.textContent = 'v' + c.version;
    }
    $('nav-account').textContent = c.username || '未配置账号';
  } catch (e) {}

  // 再按实际登录态覆盖一次：换过账号的话，config 里的手机号是旧的
  if (window.refreshAccountTag) refreshAccountTag();
  setInterval(() => { if (window.refreshAccountTag) refreshAccountTag(); }, 15000);

  poll();
  setInterval(poll, 1000);
  // 上次关程序时可能已经下载好更新包，启动就把它摆出来
  syncUpdateState();
  setTimeout(checkUpdateSilently, 3000);
  setInterval(checkUpdateSilently, 6 * 3600 * 1000);
})();
