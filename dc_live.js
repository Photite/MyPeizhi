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
