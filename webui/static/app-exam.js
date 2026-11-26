/* 考试列表、考场浏览器、自动作答 */

/* ---------- 考试 ---------- */
/* 同一时间只发一轮请求：切页和点刷新很容易同时触发，
   两份并发拉取会互相等，界面就一直显示「正在读取」。 */
let examsLoading = false;

async function loadExams() {
  if (examsLoading) return;
  examsLoading = true;
  try {
    await loadExamsOnce();
  } finally {
    examsLoading = false;
  }
}

async function loadExamsOnce() {
  const box = $('exam-list');
  box.innerHTML = '';
  box.appendChild(emptyState('正在读取考试列表…'));
  $('exam-hint').textContent = '';
  try {
    // 不再往这里塞账号密码：列表用的是「登录学习通」保存下来的那份登录态
    const r = await post('/api/exams', {});
    examCourses = r.courses || [];
    if (!examCourses.length) {
      box.innerHTML = '';
      box.appendChild(emptyState('没有找到已发布的考试', '课程考试发布后会出现在这里。', loadExams));
      return;
    }
    $('exam-hint').textContent = '共 ' + r.total + ' 场';
    box.innerHTML = '';
    const list = document.createElement('div');
    list.className = 'list';
    examCourses.forEach(group => {
      group.items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'list-row';
        const name = document.createElement('span');
        name.className = 'name';
        name.innerHTML = '<small></small><span></span>';
        name.querySelector('small').textContent = group.course + ' / ';
        name.querySelector('span').textContent = item.name;
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = [item.status, item.expire].filter(Boolean).join(' · ') || '—';
        const actions = document.createElement('span');
        actions.className = 'actions';
        const finished = item.status === '已完成' || item.status === '已批阅';
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = finished ? '重考' : '开始';
        btn.title = '打开考试窗口：你过验证码，程序自动答题';
        btn.onclick = () => openExamBrowser(group, item, btn, finished ? 'retake' : 'start');
        actions.appendChild(btn);
        row.appendChild(name); row.appendChild(meta); row.appendChild(actions);
        list.appendChild(row);
      });
    });
    box.appendChild(list);
  window.stagger(list, '.list-row');
  } catch (e) {
    box.innerHTML = '';
    box.appendChild(errorState('读取失败：' + e.message, loadExams));
  }
}

async function openExamBrowser(group, item, btn, mode) {
  const tip = mode === 'retake'
    ? '重考「' + item.name + '」？\n\n会打开考试窗口，你在里面点重考并完成验证码，之后程序自动答题；答完会提示你检查后手动交卷。重考次数会用掉一次。'
    : '开始「' + item.name + '」？\n\n会打开考试窗口，你在里面点进入考试并完成验证码，之后程序自动答题；答完会提示你检查后手动交卷。';
  if (!confirm(tip)) return;
  const label = mode === 'retake' ? '重考' : '开始';
  if (btn) { btn.disabled = true; btn.textContent = '打开中…'; }

  const q = new URLSearchParams({
    redo: 1, taskrefId: item.exam_id, courseId: group.courseId,
    classId: group.clazzId, role: '', source: 0,
    enc_task: item.enc_task || '', cpi: group.cpi, vx: 0, examsignal: 1
  });
  const url = 'https://mooc1.chaoxing.com/exam-ans/exam/phone/task-exam?' + q.toString();
  try {
    await syncExamStage(true);
    const res = await post('/api/exam/browser', {url});
    $('btnExamClose').hidden = !(res && res.embedded);
    setMsg('考场页面已嵌到下方区域：在里面点「进入考试」并完成验证码，程序会自动接手', 'warn');
    $('exam-hint').textContent = '等待你在下方考场页面里进入考场…';
    $('app').classList.remove('nologs');
    // 按钮必须复位：以前成功后永远停在「打开中…」，用户以为还在加载
    if (btn) { btn.disabled = false; btn.textContent = label; }
    watchExamBrowser(group, item, btn);
  } catch (e) {
    alert('打开考试窗口失败：' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = label; }
    setMsg('打开考试窗口失败：' + e.message, 'err');
  }
}

let examWatchGen = 0;

function watchExamBrowser(group, item, btn) {
  if (examTimer) clearInterval(examTimer);
  // 代次守卫：setInterval 的回调是异步的，fetch 超过 1 秒时下一个 tick 会并发进来，
  // 两个 tick 都看到 enc 就会发两次 autodrive，第二次拿到 409 后又会重开 watcher，
  // 反而把刚开始的状态轮询干掉，界面上写「自动作答没能开始」，实际卷子正在答。
  const gen = ++examWatchGen;
  let ticks = 0;
  examTimer = setInterval(async () => {
    if (gen !== examWatchGen) return;
    ticks++;
    if (ticks > 420) {
      clearInterval(examTimer); examTimer = null;
      $('exam-hint').textContent = '等待超时，未检测到进入考场';
      return;
    }
    try {
      const r = await fetch('/api/exam/browser');
      const d = await r.json();
      if (gen !== examWatchGen) return;
      if (!d.enc) return;
      clearInterval(examTimer); examTimer = null;
      $('exam-hint').textContent = '已进入考场，开始自动答题…';
      setMsg('已接手考试，正在答题', 'ok');
      try {
        await post('/api/exam/autodrive', {course: (group && group.course) || ''});
      } catch (err) {
        if (/已经在自动作答/.test(err.message || '')) {
          // 409 = 另一个 tick 已经启动过了，直接转状态轮询，别再重开 watcher
          startExamPolling();
          return;
        }
        // 这一步失败以前被空 catch 吞掉：界面停在「正在答题」，其实一题没答。
        $('exam-hint').textContent = '自动作答没能开始';
        setMsg('自动作答没能开始：' + err.message, 'err');
        setTimeout(() => watchExamBrowser(group, item, btn), 2000);
        return;
      }
      startExamPolling();
    } catch (e) {
      $('exam-hint').textContent = '读取考场状态失败，正在重试…';
    }
  }, 1000);
}

function startExamPolling() {
  examWatchGen++;               // 让还在飞的 watcher tick 立刻失效
  if (examTimer) clearInterval(examTimer);
  examTimer = setInterval(async () => {
    try {
      const r = await fetch('/api/exam/status');
      const d = await r.json();
      $('face-card').hidden = d.status !== 'waiting_face';
      if (d.status === 'running') $('exam-hint').textContent = '答题中，已提交 ' + d.answered + ' 题';
      if (d.status === 'done') {
        clearInterval(examTimer); examTimer = null;
        // 交卷由人来做：程序只负责把题答完，然后告诉你可以交了
        $('exam-hint').textContent =
          '作答结束（已答 ' + d.answered + ' 题），请在考场窗口里检查后手动交卷';
        setMsg('作答结束，交卷由你手动完成', 'ok');
        setTimeout(loadExams, 800);
      }
      if (d.status === 'error') {
        clearInterval(examTimer); examTimer = null;
        $('exam-hint').textContent = '已中断';
        setMsg('考试中断：' + d.error, 'err');
        setTimeout(loadExams, 800);
      }
    } catch (e) {}
  }, 1500);
}

$('about-kuan').onclick = async () => {
  try {
    await navigator.clipboard.writeText('30432128');
    setMsg('酷安号已复制', 'ok');
  } catch (e) {
    setMsg('复制失败，酷安号是 30432128', 'warn');
  }
};
$('btnFeedback').onclick = () => {
  $('feedback-dialog').showModal();
};
$('feedback-cancel').onclick = () => $('feedback-dialog').close();
$('feedback-send').onclick = async () => {
  const text = $('feedback-text').value.trim();
  if (!text) { setMsg('先写点内容再发', 'err'); return; }
  const btn = $('feedback-send');
  btn.disabled = true;
  flashIcon(btn, 'loader', 0);
  setBtnText(btn, '发送中…');
  let context = '版本 ' + $('ver-current').textContent;
  if ($('feedback-logs').checked) {
    const lines = Array.from($('logs').children).slice(-100)
      .map(el => el.textContent);
    if (lines.length) context += '\n\n--- 最近日志 ---\n' + lines.join('\n');
  }
  try {
    const r = await post('/api/feedback/push', {
      kind: 'feedback', module: 'ui', message: text, context: context
    });
    $('feedback-dialog').close();
    $('feedback-text').value = '';
    setMsg(r.message || '已发送', 'ok');
    flashIcon(btn, 'success');
    window.setIcon('ico-fb', 'Check');
    setTimeout(() => window.setIcon('ico-fb', 'Message'), 2200);
  } catch (e) {
    setMsg('发送失败：' + e.message, 'err');
    flashIcon(btn, 'failed');
  } finally {
    btn.disabled = false;
    setBtnText(btn, '发送');
  }
};

$('btnExamRefresh').onclick = () => actWithFeedback('btnExamRefresh', loadExams);

/* 登录只有一个按钮，按状态变形：
   未登录 →「登录学习通」（打开窗口）→「我已完成登录」→ 登录后变「切换账号」。 */
let loginPhase = 'out';   // out | opened | in

function paintLoginButton() {
  const btn = $('btnLogin');
  if (!btn) return;
  if (loginPhase === 'opened') {
    setBtnText(btn, '我已完成登录');
    btn.classList.add('primary');
  } else if (loginPhase === 'in') {
    setBtnText(btn, '切换账号');
    btn.classList.remove('primary');
  } else {
    setBtnText(btn, '登录学习通');
    btn.classList.add('primary');
  }
}

function setWho(text, ok) {
  const el = $('exam-who');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('ok', !!ok);
}

async function refreshWho() {
  try {
    const r = await fetch('/api/login/who');
    const d = await r.json();
    if (d.ok && d.name) {
      loginPhase = 'in';
      setWho('已登录 · ' + d.name, true);
    } else if (d.ok && d.uid) {
      loginPhase = 'in';
      setWho('已登录', true);
    } else {
      loginPhase = 'out';
      setWho('未登录', false);
    }
  } catch (e) {
    loginPhase = 'out';
    setWho('未登录', false);
  }
  const tip = $('login-hint');
  if (tip) tip.hidden = loginPhase === 'in';
  paintLoginButton();
}

$('btnLogin').onclick = async () => {
  const btn = $('btnLogin');
  if (loginPhase === 'opened') {
    flashIcon(btn, 'loader', 0);
    $('login-hint').textContent = '正在读取窗口里的登录状态…';
    try {
      const r = await post('/api/login/collect', {});
      $('login-hint').textContent = r.message || '登录状态已保存';
      flashIcon(btn, 'success');
      await refreshWho();
      // 侧栏底部也要跟着换成新账号，否则界面还显示上一个号
      if (window.refreshAccountTag) await refreshAccountTag();
      await loadExams();
    } catch (e) {
      $('login-hint').textContent = '读取登录状态失败：' + e.message;
      flashIcon(btn, 'failed');
    }
    return;
  }

  flashIcon(btn, 'loader', 0);
  try {
    const r = await post('/api/login/open', {});
    loginPhase = 'opened';
    paintLoginButton();
    $('login-hint').textContent = r.message
      || '在下方窗口里登录，完成后点「我已完成登录」';
    flashIcon(btn, 'success');
  } catch (e) {
    // 直接把服务端的原因显示出来：例如「刷课任务正在运行，请先停止再换账号」。
    // 以前统一加「打不开登录页」，用户根本看不出是被什么挡住了。
    $('login-hint').textContent = e.message;
    flashIcon(btn, 'failed');
  }
};

$('btnOpenUrl').onclick = async () => {
  const input = $('open-url');
  let url = (input.value || '').trim();
  if (!url) {
    setMsg('先把要打开的网址粘到左边输入框', 'err');
    input.focus();
    return;
  }
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  flashIcon('btnOpenUrl', 'loader', 0);
  try {
    await syncExamStage(true);
    const res = await post('/api/exam/browser', {url: url});
    $('btnExamClose').hidden = !(res && res.embedded);
    $('exam-hint').textContent = '已在下方的浏览器里打开';
    setMsg('页面已打开，复制粘贴限制已解除', 'ok');
    flashIcon('btnOpenUrl', 'success');
  } catch (e) {
    setMsg('打不开：' + e.message, 'err');
    flashIcon('btnOpenUrl', 'failed');
  }
};
$('btnExamClose').onclick = async () => {
  if ($('exam-hint').textContent.includes('答题中')
      && !confirm('正在自动答题，关掉会中断。确定关闭？')) return;
  $('btnExamClose').hidden = true;
  $('exam-hint').textContent = '';
  try {
    await post('/api/exam/browser/close', {});
  } catch (e) {
    // 关不掉就把按钮放回来，不然用户连再点一次的入口都没有
    $('btnExamClose').hidden = false;
    setMsg('关闭考场失败：' + e.message, 'err');
  }
};
$('btnFaceDone').onclick = async () => {
  try {
    await post('/api/exam/face_done', {});
    $('face-card').hidden = true;
  } catch (e) {
    alert('提交失败：' + e.message);
  }
};

$('btnTestSearch').onclick = async () => {
  flashIcon('btnTestSearch', 'loader', 0);
  const hint = $('search-hint');
  hint.textContent = '测试中…';
  try {
    const d = await post('/api/test-search', {
      search_url: $('search_url').value.trim(),
      search_key: $('search_key').value.trim()
    });
    hint.textContent = d.message || '正常';
    flashIcon('btnTestSearch', 'success');
  } catch (e) {
    hint.textContent = e.message;
    flashIcon('btnTestSearch', 'failed');
  }
};
