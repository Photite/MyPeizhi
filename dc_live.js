// dc_live.js —— 兼作 Loon http-request 与 http-response 脚本（同一个文件，自动判断）
// 只记录，不改请求/响应
(function () {
  var url = ($request && $request.url) || "";
  if (!/htxapi\.space\/api\/live\//.test(url)) { $done({}); return; }

  if (typeof $response !== "undefined" && $response) {
    console.log("DCLIVE_RESP " + $response.status + " " + url);
    try { console.log("DCLIVE_RESPHDR " + JSON.stringify($response.headers)); } catch (e) {}
    console.log("DCLIVE_RESPBODY " + String($response.body || "").slice(0, 8000));
  } else {
    console.log("DCLIVE_REQ " + $request.method + " " + url);
    try { console.log("DCLIVE_REQHDR " + JSON.stringify($request.headers)); } catch (e) {}
    if ($request.body) console.log("DCLIVE_REQBODY " + String($request.body).slice(0, 4000));
  }
  $done({});
})();
