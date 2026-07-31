/**
 * StudyTrace 启动错误处理脚本
 * 当主应用模块加载失败时显示可重试的错误提示。
 */
(function () {
  function showBootError() {
    var status = document.getElementById('studytrace-boot-status')
    if (!status) return

    status.textContent = '页面资源加载失败，请确认轻量服务已启动后重试。'
    status.style.color = '#b91c1c'

    var retry = document.createElement('button')
    retry.type = 'button'
    retry.textContent = '重新加载'
    retry.style.cssText =
      'display:block;margin:16px auto 0;padding:8px 16px;border:0;' +
      'border-radius:8px;background:#4f46e5;color:white;cursor:pointer'
    retry.onclick = function () {
      window.location.reload()
    }
    status.appendChild(retry)
  }

  window.__studyTraceBootError = showBootError
  window.__studyTraceBootTimer = window.setTimeout(showBootError, 12000)
})()
