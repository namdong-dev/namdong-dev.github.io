/*
 * 공통 기능: 데이터 정리, 상태 저장, 사이드바
 * (기존 sidebar.py + st.session_state 역할)
 */
(function () {
  "use strict";

  var STATE_KEY = "hiking-mate-state";
  var DEFAULT_STATE = {
    course: null, // null = 전체 코스 보기
    showPaths: true,
    showPline: true,
  };

  // ---------- 유틸 ----------
  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "className") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "html") node.innerHTML = value;
        else if (key.indexOf("on") === 0) node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : value);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  // ---------- 데이터 (js/data.js의 window.HIKING_DATA) ----------
  var cachedData = null;

  function loadData() {
    if (cachedData) return cachedData;
    var raw = window.HIKING_DATA;
    if (!raw) throw new Error("js/data.js를 불러오지 못했습니다.");

    var points = raw.points.map(function (row) {
      return {
        course: row[0],
        name: row[1],
        lat: row[2],
        lng: row[3],
        elapsed: row[4],
        image: row[5],
      };
    });

    // 데이터에 등장하는 순서대로 코스 목록 생성
    var courseCodes = [];
    points.forEach(function (p) {
      if (courseCodes.indexOf(p.course) === -1) courseCodes.push(p.course);
    });

    cachedData = { config: raw, points: points, courseCodes: courseCodes };
    return cachedData;
  }

  function courseName(config, code) {
    var course = config.courses[code];
    return course && course.name ? course.name : code + "코스";
  }

  // ---------- 코스 색 ----------
  var INK = "#232323";
  var PAPER = "#f7f7f7";

  function courseColor(config, code) {
    var course = config.courses[code];
    return (course && course.color) || INK;
  }

  function luminance(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m) return null;
    return [m[1], m[2], m[3]]
      .map(function (h) {
        var v = parseInt(h, 16) / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      })
      .reduce(function (sum, v, i) {
        return sum + v * [0.2126, 0.7152, 0.0722][i];
      }, 0);
  }

  // 코스 색 위 글자: 흰색과 무광 검정 중 대비가 더 큰 쪽
  function courseTextColor(config, code) {
    var l = luminance(courseColor(config, code));
    if (l === null) return PAPER;
    var onPaper = (luminance(PAPER) + 0.05) / (l + 0.05);
    var onInk = (l + 0.05) / (luminance(INK) + 0.05);
    return onPaper >= onInk ? PAPER : INK;
  }

  /** 코스 글자 배지 (등산로 표지처럼 코스 색 사각형에 글자) */
  function courseBadge(config, code) {
    return el("span", {
      className: "course-badge",
      style: "background:" + courseColor(config, code) + ";color:" + courseTextColor(config, code),
      "aria-hidden": "true",
      text: code,
    });
  }

  // ---------- 상태 (st.session_state 대체) ----------
  function readState() {
    try {
      var saved = JSON.parse(sessionStorage.getItem(STATE_KEY) || "{}");
      var state = Object.assign({}, DEFAULT_STATE, saved);
    } catch (e) {
      state = Object.assign({}, DEFAULT_STATE);
    }
    // 파일로 직접 열면 브라우저에 따라 페이지끼리 저장소를 공유하지 않으므로
    // 선택한 코스는 주소(?course=A)로도 전달합니다.
    var params = new URLSearchParams(window.location.search);
    if (params.has("course")) state.course = params.get("course") || null;
    return state;
  }

  function writeState(state) {
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (e) {
      /* 저장 불가 환경은 무시 */
    }
  }

  // ---------- 사이드바 ----------
  var MOBILE_QUERY = window.matchMedia("(max-width: 767.98px)");
  var courseSetter = null; // renderSidebar가 정하는 코스 변경 함수
  var settingsUpdater = null; // renderSidebar가 정하는 설정 저장 함수

  function setSidebarOpen(open) {
    document.body.classList.toggle("sidebar-collapsed", !open);
    var toggle = document.getElementById("sidebar-open");
    if (toggle) toggle.setAttribute("aria-expanded", String(open));
    if (!MOBILE_QUERY.matches) {
      try {
        sessionStorage.setItem("hiking-mate-sidebar", open ? "open" : "closed");
      } catch (e) {}
    }
    // 지도 크기 재계산
    window.dispatchEvent(new Event("sidebar-toggle"));
  }

  function initialSidebarOpen() {
    if (MOBILE_QUERY.matches) return false;
    try {
      return sessionStorage.getItem("hiking-mate-sidebar") !== "closed";
    } catch (e) {
      return true;
    }
  }

  function withCourse(href, course) {
    return course ? href + "?course=" + encodeURIComponent(course) : href;
  }

  function navButton(label, href, current, course) {
    var link = el("a", {
      className: "st-button" + (current ? " is-current" : ""),
      href: withCourse(href, course),
      "data-href": href,
      "aria-current": current ? "page" : null,
      text: label,
    });
    return link;
  }

  function refreshNavLinks(course) {
    document.querySelectorAll("#sidebar a[data-href]").forEach(function (a) {
      a.setAttribute("href", withCourse(a.getAttribute("data-href"), course));
    });
    if (window.history && window.history.replaceState) {
      var url = withCourse(window.location.pathname.split("/").pop() || "index.html", course);
      window.history.replaceState(null, "", url + window.location.hash);
    }
  }

  /**
   * 사이드바를 그리고 설정이 바뀔 때마다 onChange(settings)를 호출합니다.
   * options.page: "map" | "guide" | "about"
   */
  function renderSidebar(options, data, onChange) {
    var state = readState();

    if (state.course && data.courseCodes.indexOf(state.course) === -1) {
      state.course = null;
    }

    function settings() {
      return {
        course: state.course,
        showPaths: state.showPaths,
        showPline: state.showPline,
        selectedCourses: state.course ? [state.course] : data.courseCodes.slice(),
      };
    }

    settingsUpdater = function (patch) {
      Object.assign(state, patch);
      writeState(state);
      if (onChange) onChange(settings());
    };

    courseSetter = function (value) {
      Object.assign(state, { course: value || null });
      writeState(state);
      refreshNavLinks(state.course);
      if (onChange) onChange(settings());
    };

    var sidebar = document.getElementById("sidebar");
    sidebar.innerHTML = "";
    sidebar.appendChild(
      el("div", { className: "sidebar-inner" }, [
        el(
          "button",
          {
            type: "button",
            className: "sidebar-close",
            "aria-label": "메뉴 닫기",
            title: "메뉴 닫기",
            onclick: function () {
              setSidebarOpen(false);
            },
          },
          [icon("M6 6l12 12M18 6L6 18")]
        ),
        el("div", { className: "sidebar-brand" }, [
          el("img", { src: "logo_real.svg", alt: "인천남동고등학교", width: "48", height: "48" }),
          el("span", { text: "남동고 등산 메이트" }),
        ]),
        el("nav", { className: "sidebar-nav", "aria-label": "페이지" }, [
          navButton("지도", "index.html", options.page === "map", state.course),
          navButton("이용 방법", "guide.html", options.page === "guide", state.course),
          navButton("소개", "about.html", options.page === "about", state.course),
        ]),
      ])
    );

    return settings();
  }

  /** 선 아이콘 (24px 격자, 굵기 2로 통일) */
  function icon(d, size) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size || 20));
    svg.setAttribute("height", String(size || 20));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "icon");
    var path = document.createElementNS(ns, "path");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("d", d);
    svg.appendChild(path);
    return svg;
  }

  function setupSidebarShell() {
    var openBtn = el(
      "button",
      {
        type: "button",
        id: "sidebar-open",
        className: "sidebar-open",
        "aria-controls": "sidebar",
        title: "사이드바 열기",
        onclick: function () {
          setSidebarOpen(true);
        },
      },
      [icon("M4 7h16M4 12h16M4 17h16"), el("span", { text: "메뉴" })]
    );
    var backdrop = el("div", {
      className: "sidebar-backdrop",
      onclick: function () {
        setSidebarOpen(false);
      },
    });
    // 사이드바가 닫혀 있을 때 화면 위에 고정되는 바 (본문이 버튼 밑으로 비치지 않게 배경을 깔아 둠)
    var topbar = el("header", { className: "topbar" }, [
      openBtn,
      el("span", { className: "topbar-title", text: "남동고 등산 메이트" }),
    ]);
    document.body.appendChild(topbar);
    document.body.appendChild(backdrop);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && MOBILE_QUERY.matches && !document.body.classList.contains("sidebar-collapsed")) {
        setSidebarOpen(false);
      }
    });
    document.body.classList.add("no-transition");
    setSidebarOpen(initialSidebarOpen());
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.body.classList.remove("no-transition");
      });
    });
  }

  function showLoadError(error) {
    var main = document.getElementById("page-content") || document.body;
    var box = el("div", { className: "st-alert st-alert-error" }, [
      el("p", { text: "데이터를 불러오지 못했습니다. (" + error.message + ")" }),
      el("p", { text: "js 폴더와 html 파일이 같은 위치에 있는지 확인하세요." }),
    ]);
    main.insertBefore(box, main.firstChild);
    console.error(error);
  }

  /** 페이지 초기화 진입점 */
  // 저작권 표시의 연도를 올해로 맞춤 (<span class="js-year">)
  function fillYear() {
    var year = String(new Date().getFullYear());
    document.querySelectorAll(".js-year").forEach(function (node) {
      node.textContent = year;
    });
  }

  // body.no-copy: 글자 선택, 이미지 끌기, 우클릭 메뉴, 복사를 막음
  // (선택·끌기는 CSS에서도 막고, 여기서는 CSS로 막을 수 없는 동작을 처리)
  function blockCopy() {
    if (!document.body.classList.contains("no-copy")) return;
    ["contextmenu", "dragstart", "selectstart", "copy", "cut"].forEach(function (type) {
      document.addEventListener(type, function (e) {
        // 입력 칸은 예외 (지금은 없지만 나중에 검색 칸 등을 넣을 때를 대비)
        var t = e.target;
        if (t && t.closest && t.closest("input, textarea, [contenteditable]")) return;
        e.preventDefault();
      });
    });
  }

  function initPage(options, onReady) {
    fillYear();
    blockCopy();
    setupSidebarShell();
    try {
      var data = loadData();
    } catch (error) {
      showLoadError(error);
      return;
    }
    var settings = renderSidebar(options, data, function (next) {
      if (onReady && onReady.onChange) onReady.onChange(next);
    });
    if (onReady && onReady.onInit) onReady.onInit(data, settings);
  }

  /** 코스를 바꿈 (code가 null이면 전체 코스) */
  function selectCourse(code) {
    if (courseSetter) courseSetter(code);
  }

  /** 지점·연결선 표시 같은 설정을 저장 (예: { showPaths: false }) */
  function saveSettings(patch) {
    if (settingsUpdater) settingsUpdater(patch);
  }

  window.HikingMate = {
    initPage: initPage,
    openSidebar: function () {
      setSidebarOpen(true);
    },
    isMobile: function () {
      return MOBILE_QUERY.matches;
    },
    selectCourse: selectCourse,
    saveSettings: saveSettings,
    courseName: courseName,
    courseColor: courseColor,
    courseTextColor: courseTextColor,
    courseBadge: courseBadge,
    icon: icon,
    escapeHtml: escapeHtml,
    el: el,
  };
})();
