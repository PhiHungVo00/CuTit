(function () {
  var params = new URLSearchParams(location.hash.replace(/^#/, ''));
  var state = params.get('state');
  // Xóa token khỏi URL và lịch sử trước khi chuyển tiếp
  history.replaceState(null, '', location.pathname);
  if (state) {
    var channel = new BroadcastChannel('becutit-google');
    channel.postMessage({
      state: state,
      idToken: params.get('id_token') || undefined,
      error: params.get('error') || undefined
    });
    channel.close();
  }
  window.close();
})();
