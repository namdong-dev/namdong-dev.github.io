/*
 * 지도 페이지 (기존 map_page.py + map.py 역할)
 */
(function () {
  "use strict";

  var HM = window.HikingMate;
  var el = HM.el;
  var esc = HM.escapeHtml;

  var leafletMap = null;
  var markerLayer = null;
  var lineLayer = null;
  var markers = []; // data.points와 같은 순서
  var CAN_HOVER = window.matchMedia("(hover: hover)").matches;
  var SUMMIT = "정상";

  // 모바일 전체 화면 지도에서 위 캡슐·아래 패널에 가리지 않도록 두는 여백 (px)
  var MOBILE_TOP = 88;

  // 접힌 패널이 화면 아래에서 차지하는 높이 + 여유 (CSS --sheet-peek 값을 따름)
  function mobileBottom() {
    var peek = getComputedStyle(document.body).getPropertyValue("--sheet-peek").trim();
    var rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    var px = /rem$/.test(peek) ? parseFloat(peek) * rem : parseFloat(peek) || 136;
    return Math.round(px + 14);
  }

  function mapPadding() {
    return HM.isMobile()
      ? { paddingTopLeft: [24, MOBILE_TOP], paddingBottomRight: [24, mobileBottom()] }
      : { padding: [36, 36] };
  }

  // images/A입구.jpg -> images/w400/A입구.jpg (tools/make_thumbnails.py가 만든 축소본)
  function sizedImage(path, dir) {
    var m = /^images\/([^/]+)\.(jpe?g|png)$/i.exec(path || "");
    return m ? "images/" + dir + "/" + m[1] + ".jpg" : path;
  }

  // "4:21" -> "출발 후 4분 21초", "0:00" -> "출발 지점"
  function elapsedLabel(elapsed) {
    var m = /^(\d+):(\d{2})$/.exec(elapsed || "");
    if (!m) return "";
    var min = parseInt(m[1], 10);
    var sec = parseInt(m[2], 10);
    if (!min && !sec) return "출발 지점";
    return "출발 후 " + (min ? min + "분" : "") + (min && sec ? " " : "") + (sec ? sec + "초" : "");
  }

  function coursePoints(data, code) {
    return data.points.filter(function (p) {
      return p.course === code;
    });
  }

  function popupHtml(point, subtitle) {
    var time = elapsedLabel(point.elapsed);
    return (
      '<div class="point-popup">' +
      "<h4>" + esc(point.name) + "</h4>" +
      "<p>" + esc(subtitle) + "</p>" +
      (time ? '<p class="point-popup-time">' + esc(time) + "</p>" : "") +
      (point.image
        ? '<a class="popup-photo" href="' + esc(sizedImage(point.image, "w1280")) + '">' +
          '<img src="' + esc(sizedImage(point.image, "w400")) + '" width="180" height="180" alt="' +
          esc(point.name) + ' 사진"></a>'
        : "") +
      "</div>"
    );
  }

  // 지도 핀: 코스 색 물방울 안에 지점 번호(코스 하나) 또는 코스 글자(전체)
  function pinIcon(fill, textColor, label, summit) {
    var inner = summit
      ? '<path d="M9 20l4.5-7 2.5 3.5 2-2.5 3 6z" fill="' + textColor + '"/>'
      : '<text x="15" y="19.5" text-anchor="middle" fill="' + textColor + '">' + esc(label) + "</text>";
    return L.divIcon({
      className: "pin",
      html:
        '<svg viewBox="0 0 30 40" width="30" height="40" aria-hidden="true">' +
        '<path d="M15 38.5S3 24.6 3 15a12 12 0 0 1 24 0c0 9.6-12 23.5-12 23.5z" fill="' + fill +
        '" stroke="#f7f7f7" stroke-width="2"/>' +
        inner +
        "</svg>",
      iconSize: [30, 40],
      iconAnchor: [15, 39],
      popupAnchor: [0, -34],
      tooltipAnchor: [0, -26],
    });
  }

  function createMap(config) {
    leafletMap = L.map("map", {
      center: config.map.center,
      zoom: config.map.zoom,
      zoomControl: true,
    });
    // Leaflet 표시는 끄고, OpenStreetMap 출처 표시(이용 조건)만 남김
    leafletMap.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(leafletMap);

    lineLayer = L.layerGroup();
    markerLayer = L.layerGroup();

    // 지점·연결선 표시는 지도 오른쪽 위 레이어 버튼에서 켜고 끔
    L.control
      .layers(null, { "등산로 지점": markerLayer, "등산로 연결선": lineLayer }, { collapsed: true })
      .addTo(leafletMap);
    leafletMap.on("overlayadd overlayremove", function (e) {
      var visible = e.type === "overlayadd";
      HM.saveSettings(e.layer === markerLayer ? { showPaths: visible } : { showPline: visible });
    });

    var resize = function () {
      if (leafletMap) leafletMap.invalidateSize();
    };
    window.addEventListener("resize", resize);
    window.addEventListener("sidebar-toggle", function () {
      setTimeout(resize, 250);
    });
  }

  function setLayerVisible(layer, visible) {
    if (visible && !leafletMap.hasLayer(layer)) leafletMap.addLayer(layer);
    if (!visible && leafletMap.hasLayer(layer)) leafletMap.removeLayer(layer);
  }

  function addMarker(point, index, icon, subtitle) {
    var marker = L.marker([point.lat, point.lng], { icon: icon, title: point.name, alt: subtitle + " " + point.name });
    var popupOptions = { maxWidth: 220 };
    if (HM.isMobile()) {
      popupOptions.autoPanPaddingTopLeft = L.point(12, MOBILE_TOP);
      popupOptions.autoPanPaddingBottomRight = L.point(12, mobileBottom());
    }
    marker.bindPopup(popupHtml(point, subtitle), popupOptions);
    marker.on("popupopen", function (e) {
      var link = e.popup.getElement().querySelector(".popup-photo");
      if (link) link.onclick = photoClick(point, subtitle);
    });
    // 터치 화면에서는 탭하면 툴팁과 팝업이 겹치므로 마우스가 있을 때만 툴팁 표시
    if (CAN_HOVER) marker.bindTooltip(point.name, { direction: "top" });
    markerLayer.addLayer(marker);
    markers[index] = marker;
  }

  function drawLayers(data, settings) {
    var config = data.config;
    var selected = settings.selectedCourses;
    var single = selected.length === 1;
    var summitDrawn = false;
    markerLayer.clearLayers();
    lineLayer.clearLayers();
    markers = [];

    selected.forEach(function (code) {
      var points = coursePoints(data, code);
      var fill = HM.courseColor(config, code);
      var textColor = HM.courseTextColor(config, code);

      if (points.length) {
        // 바탕색 테두리를 깔아 지도 배경 위에서도 선이 잘 보이게 함
        var coords = points.map(function (p) {
          return [p.lat, p.lng];
        });
        lineLayer.addLayer(L.polyline(coords, { color: "#f7f7f7", weight: 7, opacity: 0.9 }));
        lineLayer.addLayer(L.polyline(coords, { color: fill, weight: 4, opacity: 1 }));
      }

      points.forEach(function (point, i) {
        var index = data.points.indexOf(point);
        // 전체 코스에서는 모든 코스가 만나는 정상을 핀 하나로 합침
        if (!single && point.name === SUMMIT) {
          if (summitDrawn) {
            markers[index] = markers[data.points.indexOf(summitDrawn)];
            return;
          }
          summitDrawn = point;
          addMarker(point, index, pinIcon("#232323", "#f7f7f7", "", true), "모든 코스가 만나는 정상");
          return;
        }
        var label = single ? String(i + 1) : code;
        addMarker(point, index, pinIcon(fill, textColor, label, false), HM.courseName(config, code));
      });
    });
  }

  function fitToCourses(data, settings) {
    var coords = data.points
      .filter(function (p) {
        return settings.selectedCourses.indexOf(p.course) !== -1;
      })
      .map(function (p) {
        return [p.lat, p.lng];
      });
    if (coords.length) leafletMap.fitBounds(coords, Object.assign({ maxZoom: 17 }, mapPadding()));
  }

  // 지점 순서 목록에서 누른 지점으로 지도를 옮기고 팝업을 엶
  function focusPoint(data, index) {
    var point = data.points[index];
    var mapNode = document.getElementById("map");
    // 모바일: 패널을 내려 지도가 보이게 함
    if (HM.isMobile()) setSheet(false);
    var rect = mapNode.getBoundingClientRect();
    // 지도가 상단 바에 가리거나 화면 밖에 있으면 지도를 화면 가운데로 스크롤
    var topbar = document.querySelector(".topbar");
    var top = topbar && document.body.classList.contains("sidebar-collapsed") ? topbar.offsetHeight : 0;
    if (rect.top < top || rect.bottom > window.innerHeight) {
      mapNode.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    // 애니메이션 중에 팝업을 열면 팝업이 지도 밖으로 잘리므로 바로 이동한 뒤 엶
    leafletMap.setView([point.lat, point.lng], Math.max(leafletMap.getZoom(), 17), { animate: false });
    if (markers[index] && leafletMap.hasLayer(markerLayer)) markers[index].openPopup();
  }

  // ---------- 모바일: 상단 캡슐 (메뉴 + 코스 선택 드롭다운) ----------
  var search = null;

  function renderSearch(data, settings) {
    var config = data.config;
    if (!search) {
      var select = el(
        "select",
        {
          className: "map-search-select",
          "aria-label": "코스 선택",
          onchange: function () {
            HM.selectCourse(select.value || null);
          },
        },
        [el("option", { value: "", text: config.allCoursesLabel || "전체 코스 보기" })].concat(
          data.courseCodes.map(function (code) {
            return el("option", { value: code, text: HM.courseName(config, code) });
          })
        )
      );
      var badge = el("span", { className: "map-search-badge" });
      var box = document.getElementById("map-search");
      box.appendChild(
        el(
          "button",
          { type: "button", className: "map-search-menu", "aria-label": "메뉴 열기", onclick: HM.openSidebar },
          [HM.icon("M4 7h16M4 12h16M4 17h16")]
        )
      );
      box.appendChild(el("label", { className: "map-search-field" }, [badge, select, HM.icon("M6 9l6 6 6-6", 18)]));
      search = { select: select, badge: badge };
    }
    search.select.value = settings.course || "";
    search.badge.innerHTML = "";
    search.badge.appendChild(
      settings.course ? HM.courseBadge(config, settings.course) : HM.icon("M3 20l6-11 4 6 3-4 5 9z", 20)
    );
  }

  // ---------- 모바일: 아래에서 끌어올리는 패널 ----------
  var sheet = null;

  function setSheet(expanded) {
    if (!sheet) return;
    sheet.node.classList.toggle("is-expanded", expanded);
    sheet.handle.setAttribute("aria-expanded", String(expanded));
    sheet.label.textContent = expanded ? "코스 안내 접기" : "코스 안내 펼치기";
    if (!expanded) sheet.body.scrollTop = 0;
  }

  // 손가락을 따라 패널을 움직이고, 손을 떼면 속도·위치에 따라 펼치거나 접음
  function setupSheet() {
    var node = document.getElementById("map-sheet");
    var handle = document.getElementById("sheet-handle");
    var body = document.getElementById("sheet-body");
    sheet = { node: node, handle: handle, body: body, label: handle.querySelector(".sr-only") };

    var drag = null; // { startY, base, max, offset, moved, samples }
    var suppressClick = false;

    handle.addEventListener("click", function () {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      setSheet(!node.classList.contains("is-expanded"));
    });

    // 접힌 상태에서 패널이 아래로 내려가 있는 거리 (= 패널 높이 - 보이는 높이)
    function collapsedOffset() {
      return Math.max(0, node.offsetHeight - (mobileBottom() - 14));
    }

    node.addEventListener("touchstart", function (e) {
      if (!HM.isMobile() || e.touches.length !== 1) return;
      var expanded = node.classList.contains("is-expanded");
      var inBody = body.contains(e.target);
      // 펼친 상태에서 내용이 스크롤된 중이면 내용 스크롤을 우선함
      if (expanded && inBody && body.scrollTop > 0) return;
      var max = collapsedOffset();
      drag = {
        startY: e.touches[0].clientY,
        base: expanded ? 0 : max,
        max: max,
        offset: expanded ? 0 : max,
        moved: false,
        fromBody: expanded && inBody,
        samples: [{ y: e.touches[0].clientY, t: e.timeStamp }],
      };
    }, { passive: true });

    node.addEventListener("touchmove", function (e) {
      if (!drag) return;
      var y = e.touches[0].clientY;
      var dy = y - drag.startY;
      if (!drag.moved) {
        if (Math.abs(dy) < 6) return;
        // 펼친 상태의 내용에서 위로 밀면 패널 대신 내용을 스크롤
        if (drag.fromBody && dy < 0) {
          drag = null;
          return;
        }
        drag.moved = true;
        node.classList.add("is-dragging");
      }
      e.preventDefault();
      var offset = drag.base + dy;
      // 끝을 넘으면 저항을 줘서 살짝만 따라오게 함
      if (offset < 0) offset = offset / 4;
      if (offset > drag.max) offset = drag.max + (offset - drag.max) / 4;
      drag.offset = offset;
      node.style.transform = "translateY(" + offset + "px)";
      drag.samples.push({ y: y, t: e.timeStamp });
      if (drag.samples.length > 5) drag.samples.shift();
    }, { passive: false });

    function endDrag() {
      if (!drag) return;
      var d = drag;
      drag = null;
      if (!d.moved) return;
      suppressClick = true;
      setTimeout(function () {
        suppressClick = false;
      }, 400);
      var first = d.samples[0];
      var last = d.samples[d.samples.length - 1];
      var velocity = last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0; // px/ms, 아래로 +
      var expand;
      if (Math.abs(velocity) > 0.4) expand = velocity < 0;
      else expand = d.offset < d.max / 2;
      node.classList.remove("is-dragging");
      node.style.transform = ""; // 지금 위치에서 목표 위치까지 transition으로 이어서 움직임
      setSheet(expand);
    }

    node.addEventListener("touchend", endDrag);
    node.addEventListener("touchcancel", endDrag);
  }

  // 지도 위 코스 탭: 등산로 표지처럼 코스 색 글자 배지 (지도 핀 색의 범례 역할도 함)
  function renderPicker(data, settings) {
    var config = data.config;
    var box = document.getElementById("course-picker");
    box.innerHTML = "";
    [null].concat(data.courseCodes).forEach(function (code) {
      var pressed = (settings.course || null) === code;
      var label = code ? HM.courseName(config, code) : config.allCoursesLabel || "전체 코스 보기";
      box.appendChild(
        el(
          "button",
          {
            type: "button",
            className: "course-tab" + (code ? "" : " course-tab-all"),
            title: label,
            "aria-label": label,
            "aria-pressed": String(pressed),
            onclick: function () {
              HM.selectCourse(code);
            },
          },
          [code ? HM.courseBadge(config, code) : el("span", { text: "전체" })]
        )
      );
    });
  }

  // 전체 코스 보기: 소요 시간을 비교하기 쉬운 목록 (누르면 그 코스 선택)
  function renderSummary(data, box) {
    var config = data.config;
    box.appendChild(el("h2", { className: "info-title", text: "코스" }));
    box.appendChild(
      el(
        "ul",
        { className: "course-list" },
        data.courseCodes.map(function (code) {
          var info = config.courses[code] || {};
          return el("li", null, [
            el(
              "button",
              {
                type: "button",
                className: "course-row",
                onclick: function () {
                  HM.selectCourse(code);
                },
              },
              [
                HM.courseBadge(config, code),
                el("span", { className: "course-row-body" }, [
                  el("strong", { text: HM.courseName(config, code) }),
                  el("span", { className: "course-row-desc", text: info.desc || "" }),
                ]),
                el("span", { className: "course-row-time", text: info.time || "" }),
              ]
            ),
          ]);
        })
      )
    );
  }

  // 코스 하나: 안내 + 지점 순서
  function renderDetail(data, code, box) {
    var config = data.config;
    var info = config.courses[code] || {};
    var points = coursePoints(data, code);
    box.appendChild(el("h2", { className: "info-title" }, [HM.courseBadge(config, code), HM.courseName(config, code)]));
    box.appendChild(
      el("p", { className: "course-meta" }, [
        "소요 시간 ",
        el("strong", { text: info.time || "-" }),
        " · 지점 " + points.length + "곳",
      ])
    );
    if (info.notice) box.appendChild(el("p", { className: "course-notice", text: info.notice }));
    if (info.caution) {
      box.appendChild(
        el("div", { className: "st-alert st-alert-warning has-icon" }, [
          HM.icon("M12 4l9 16H3zM12 10v4M12 17.5v.01", 20),
          el("p", null, [el("strong", { text: "주의 " }), info.caution]),
        ])
      );
    }

    box.appendChild(el("h3", { className: "course-steps-title", text: "지점 순서" }));
    box.appendChild(
      el(
        "ol",
        {
          className: "course-steps",
          style: "--course-color:" + HM.courseColor(config, code) + ";--course-text:" + HM.courseTextColor(config, code),
        },
        points.map(function (point, i) {
          return el("li", null, [
            el(
              "button",
              {
                type: "button",
                className: "course-step",
                onclick: function () {
                  focusPoint(data, data.points.indexOf(point));
                },
              },
              [
                el("span", { className: "course-step-num", text: String(i + 1) }),
                el("span", { className: "course-step-name", text: point.name }),
                el("span", { className: "course-step-time", text: elapsedLabel(point.elapsed) }),
              ]
            ),
          ]);
        })
      )
    );
  }

  function renderInfo(data, settings) {
    var box = document.getElementById("course-info");
    box.innerHTML = "";
    if (!settings.selectedCourses.length) {
      box.appendChild(el("div", { className: "st-alert st-alert-info", text: "선택된 코스가 없습니다." }));
      return;
    }
    if (settings.course) renderDetail(data, settings.course, box);
    else renderSummary(data, box);
  }

  // 지점 사진: 코스별로 가로로 넘겨 보는 썸네일 줄 (누르면 큰 사진)
  function renderPhotos(data, settings) {
    var config = data.config;
    var section = document.getElementById("photo-section");
    var list = document.getElementById("photo-list");
    list.innerHTML = "";
    section.hidden = !settings.selectedCourses.length;
    var single = settings.selectedCourses.length === 1;

    settings.selectedCourses.forEach(function (code) {
      var cards = coursePoints(data, code).map(function (point, i) {
        var caption = el("figcaption", null, [
          el("span", { className: "course-step-num", text: String(i + 1) }),
          el("span", { className: "photo-card-text" }, [
            el("strong", { text: point.name }),
            el("span", { text: elapsedLabel(point.elapsed) }),
          ]),
        ]);
        if (!point.image) {
          return el("figure", { className: "photo-card is-empty" }, [
            el("div", { className: "photo-card-img", text: "사진 준비 중" }),
            caption,
          ]);
        }
        return el("figure", { className: "photo-card" }, [
          el("a", { href: sizedImage(point.image, "w1280"), onclick: photoClick(point, HM.courseName(config, code)) }, [
            el("img", {
              className: "photo-card-img",
              src: sizedImage(point.image, "w400"),
              alt: point.name + " 사진",
              loading: "lazy",
              width: "160",
              height: "200",
            }),
          ]),
          caption,
        ]);
      });

      list.appendChild(
        el(
          "div",
          {
            className: "photo-group",
            style: "--course-color:" + HM.courseColor(config, code) + ";--course-text:" + HM.courseTextColor(config, code),
          },
          [
            single
              ? null
              : el("h3", { className: "photo-group-title" }, [HM.courseBadge(config, code), HM.courseName(config, code)]),
            el("div", { className: "photo-strip" }, cards),
          ]
        )
      );
    });
  }

  // ---------- 사진 크게 보기 ----------
  // 사진을 누르면 같은 화면 위에 사진을 띄움. 뒤로 버튼, 휴대전화 뒤로 가기, Esc로 지도 화면으로 돌아감
  var viewer = null;

  function buildViewer() {
    var img = el("img", { className: "photo-viewer-img", alt: "" });
    var title = el("strong");
    var sub = el("span");
    var dialog = el("dialog", { className: "photo-viewer", "aria-label": "사진 크게 보기" }, [
      el("div", { className: "photo-viewer-bar" }, [
        el(
          "button",
          { type: "button", className: "photo-viewer-back", onclick: closePhoto },
          [HM.icon("M19 12H5M11 18l-6-6 6-6"), el("span", { text: "뒤로" })]
        ),
        el("div", { className: "photo-viewer-title" }, [title, sub]),
      ]),
      el("div", { className: "photo-viewer-body", onclick: function (e) {
        if (e.target !== img) closePhoto();
      } }, [img]),
    ]);
    // Esc: 브라우저 기본 닫기 대신 뒤로 가기와 같은 경로로 닫아 방문 기록을 맞춤
    dialog.addEventListener("cancel", function (e) {
      e.preventDefault();
      closePhoto();
    });
    window.addEventListener("popstate", function () {
      if (dialog.open) dialog.close();
    });
    document.body.appendChild(dialog);
    return { dialog: dialog, img: img, title: title, sub: sub };
  }

  function openPhoto(point, subtitle) {
    if (!viewer) viewer = buildViewer();
    viewer.img.src = sizedImage(point.image, "w1280");
    viewer.img.alt = point.name + " 사진";
    viewer.title.textContent = point.name;
    viewer.sub.textContent = [subtitle, elapsedLabel(point.elapsed)].filter(Boolean).join(" · ");
    if (viewer.dialog.open) return;
    viewer.dialog.showModal();
    // 휴대전화 뒤로 가기가 페이지를 떠나지 않고 사진만 닫도록 방문 기록을 하나 쌓음
    history.pushState({ photoViewer: true }, "", window.location.href);
  }

  function closePhoto() {
    if (!viewer || !viewer.dialog.open) return;
    if (history.state && history.state.photoViewer) history.back(); // popstate에서 닫힘
    else viewer.dialog.close();
  }

  function photoClick(point, subtitle) {
    return function (e) {
      // 새 탭으로 열기(Ctrl·가운데 버튼 클릭)는 그대로 둠
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      openPhoto(point, subtitle);
    };
  }

  function render(data, settings) {
    if (!leafletMap) createMap(data.config);
    else leafletMap.invalidateSize();

    // 코스가 바뀔 때만 다시 그림
    // (지점·연결선 표시만 바꿀 때는 확대·이동 상태를 유지)
    var key = settings.selectedCourses.join(",");
    if (key !== renderedCourseKey) {
      // 전체 코스일 때는 접힌 패널에 안내 문구만 작게 보임
      document.body.classList.toggle("sheet-mini", !settings.course);
      if (!sheet) setupSheet();
      setSheet(false);
      drawLayers(data, settings);
      fitToCourses(data, settings);
      renderSearch(data, settings);
      renderPicker(data, settings);
      renderInfo(data, settings);
      renderPhotos(data, settings);
      renderedCourseKey = key;
    }
    setLayerVisible(markerLayer, settings.showPaths);
    setLayerVisible(lineLayer, settings.showPline);
  }

  var renderedCourseKey = null;
  var currentData = null;
  HM.initPage(
    { page: "map" },
    {
      onInit: function (data, settings) {
        currentData = data;
        render(data, settings);
      },
      onChange: function (settings) {
        if (currentData) render(currentData, settings);
      },
    }
  );
})();
