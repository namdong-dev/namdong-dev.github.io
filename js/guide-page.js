/*
 * 산행 안내 페이지: 코스 안내 표를 js/data.js에서 만듦
 * (코스 정보를 data.js 한 곳에서만 고치면 되도록)
 */
(function () {
  "use strict";

  var HM = window.HikingMate;
  var el = HM.el;

  HM.initPage(
    { page: "guide" },
    {
      onInit: function (data) {
        var config = data.config;
        var body = document.getElementById("course-table-body");
        data.courseCodes.forEach(function (code) {
          var info = config.courses[code] || {};
          body.appendChild(
            el("tr", null, [
              el("th", { scope: "row" }, [
                el("span", { className: "course-cell" }, [HM.courseBadge(config, code), HM.courseName(config, code)]),
              ]),
              el("td", { className: "num", text: info.time ? "약 " + info.time : "-" }),
              el("td", { text: info.desc || "" }),
              el("td", { text: info.notice || "" }),
            ])
          );
        });
      },
    }
  );
})();
