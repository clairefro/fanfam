const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { MAX_ZOOM, parseGedcom, displayName, dateLabel, parentsOf, ancestorRows, countPeople, labelsFit, ancestorRelationship, personDetails, RootHistory, sampleGedcom } = require("./app.js");

test("parses people, dates, family links and missing ancestors", () => {
  const tree = parseGedcom("\uFEFF0 HEAD\r\n0 @I1@ INDI\r\n1 NAME Jo /Smith/\r\n1 BIRT\r\n2 DATE ABT 1901\r\n1 FAMC @F1@\r\n0 @I2@ INDI\r\n1 NAME Pat /Smith/\r\n0 @F1@ FAM\r\n1 HUSB @I2@\r\n1 CHIL @I1@\r\n0 TRLR");
  const rows = ancestorRows(tree, "@I1@", 3);
  assert.equal(displayName(rows[0][0]), "Jo Smith");
  assert.equal(dateLabel(rows[0][0]), "1901 – ");
  assert.equal(displayName(rows[1][0]), "Pat Smith");
  assert.equal(rows[1][1], null);
  assert.deepEqual(rows[2], [null, null, null, null]);
});

test("links children listed only in a family and handles continued names", () => {
  const tree = parseGedcom("0 @C@ INDI\n1 NAME Alex /Long\n2 CONC name/\n0 @P@ INDI\n1 NAME Parent /Person/\n0 @F@ FAM\n1 WIFE @P@\n1 CHIL @C@");
  assert.equal(displayName(tree.people.get("@C@")), "Alex Longname");
  assert.equal(ancestorRows(tree, "@C@", 2)[1][1].id, "@P@");
});

test("keeps full event dates and places, including continued place names", () => {
  const tree = parseGedcom("0 @I@ INDI\n1 NAME Jo /Smith/\n1 BIRT\n2 DATE ABT 12 MAR 1901\n2 PLAC New York,\n3 CONT United States\n1 DEAT\n2 DATE 8 JUN 1980\n2 PLAC Boston\n2 NOTE ignored\n3 CONT not part of the place");
  const person = tree.people.get("@I@");
  assert.equal(person.birth, "ABT 12 MAR 1901");
  assert.equal(person.birthPlace, "New York, United States");
  assert.equal(person.death, "8 JUN 1980");
  assert.equal(person.deathPlace, "Boston");
});

test("rejects files without people and sample has five populated generations", () => {
  assert.throws(() => parseGedcom("0 HEAD\n0 TRLR"), /No people found/);
  const tree = parseGedcom(sampleGedcom());
  assert.equal(ancestorRows(tree, "@I0@", 5).flat().filter(Boolean).length, 31);
});

test("builds all eight generations, including empty ancestor slots", () => {
  const rows = ancestorRows(parseGedcom(sampleGedcom()), "@I0@", 8);
  assert.equal(rows.length, 8);
  assert.equal(rows[7].length, 128);
  assert.equal(rows.flat().length, 255);
  assert.equal(rows.flat().filter(Boolean).length, 31);
});

test("builds fifteen generations for sparse and fully populated trees", () => {
  const sparse = ancestorRows(parseGedcom(sampleGedcom()), "@I0@", 15);
  assert.equal(sparse.length, 15);
  assert.equal(sparse[14].length, 16384);
  assert.equal(sparse.flat().length, 32767);
  assert.equal(countPeople(sparse), 31);

  const tree = { people: new Map(), families: new Map() };
  for (let index = 0; index < 32767; index++) {
    const id = String(index);
    tree.people.set(id, { id, childFamilies: index < 16383 ? [id] : [] });
    if (index < 16383) tree.families.set(id, { husband: String(index * 2 + 1), wife: String(index * 2 + 2) });
  }
  const rows = ancestorRows(tree, "0", 15);
  assert.equal(countPeople(rows), 32767);
  assert.equal(rows[13][0].id, "8191");
  assert.equal(rows[13][8191].id, "16382");
  assert.match(ancestorRelationship(13, 8191), /^Maternal 11th great-grandmother/);
  assert.equal(rows[14][0].id, "16383");
  assert.equal(rows[14][16383].id, "32766");
  assert.match(ancestorRelationship(14, 16383), /^Maternal 12th great-grandmother/);
});

test("dense outer-ring labels fit at maximum zoom even in a narrow viewport", () => {
  const ringWidth = (420 - 62) / 14;
  const outerArc = (420 - ringWidth / 2) * Math.PI / 16384;
  assert.equal(labelsFit(outerArc, ringWidth, 1), false);
  assert.equal(labelsFit(outerArc, ringWidth, 280 / 1000 * MAX_ZOOM / 100), true);
});

test("supports the root picker, chart interactions, and SVG export", async () => {
  class Element {
    constructor(tag = "div") {
      this.tag = tag;
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      this.style = { setProperty(name, value) { this[name] = value; }, getPropertyValue(name) { return this[name] || ""; } };
      this.classList = { add() {}, remove() {}, toggle() {} };
      this.clientWidth = 800;
      this.clientHeight = 600;
      this.scrollLeft = 0;
      this.scrollTop = 0;
      this.offsetWidth = 320;
      this.offsetHeight = 100;
      this.hidden = false;
      this.value = "";
      this._text = "";
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    removeAttribute(name) { delete this.attributes[name]; }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
    get firstElementChild() { return this.children[0]; }
    get lastElementChild() { return this.children.at(-1); }
    append(...children) {
      for (const child of children) {
        if (child.tag === "#fragment") this.append(...child.children);
        else { child.parentElement = this; this.children.push(child); }
      }
    }
    replaceChildren(...children) { this.children = []; this._text = ""; this.append(...children); }
    addEventListener(name, listener) { (this.listeners[name] ||= []).push(listener); }
    emit(name, event = {}) {
      return Promise.all((this.listeners[name] || []).map(listener => listener({
        target: this, relatedTarget: null, preventDefault() {}, stopPropagation() {}, ...event
      })));
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 800 * (parseFloat(this.style.width) || 100) / 100, height: 600 };
    }
    closest(selector) {
      for (let node = this; node; node = node.parentElement) {
        if ((node.getAttribute("class") || "").split(" ").includes(selector.slice(1))) return node;
      }
      return null;
    }
    contains(target) { return this === target || this.children.some(child => child.contains(target)); }
    querySelectorAll(selector) {
      return this.children.flatMap(child => [
        ...((child.getAttribute("class") || "").split(" ").includes(selector.slice(1)) ? [child] : []),
        ...child.querySelectorAll(selector)
      ]);
    }
    cloneNode(deep = false) {
      const clone = new Element(this.tag);
      clone.attributes = { ...this.attributes };
      clone._text = this._text;
      if (deep) clone.append(...this.children.map(child => child.cloneNode(true)));
      return clone;
    }
    click() {}
    focus() { document.activeElement = this; }
    select() {}
    scrollIntoView() {}
    remove() {
      if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this);
      this.parentElement = null;
    }
  }
  const elements = new Map();
  const document = {
    body: new Element("body"),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement(tag) { return new Element(tag); },
    createElementNS(namespace, tag) { return new Element(tag); },
    createDocumentFragment() { return new Element("#fragment"); },
    addEventListener() {},
    activeElement: null
  };
  document.getElementById("settings-panel").parentElement = new Element();
  document.getElementById("root-picker").append(document.getElementById("root-search"), document.getElementById("root-toggle"), document.getElementById("root-popup"));
  document.getElementById("root-popup").append(document.getElementById("root-options"), document.getElementById("root-empty"));
  let exported;
  const window = { innerWidth: 1200, innerHeight: 800, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("./app.js"), "utf8"), {
    document, window, Element, TextDecoder, Uint8Array, Blob,
    URL: { createObjectURL() { return "blob:test"; }, revokeObjectURL() {} },
    XMLSerializer: class { serializeToString(node) { exported = node; return ""; } },
    setTimeout() { return 1; }, clearTimeout() {}
  });

  const search = elements.get("root-search");
  const options = elements.get("root-options");
  assert.equal(search.value, "Eleanor Bennett (b. 1988)");
  search.value = "hAy";
  await search.emit("input");
  assert.equal(elements.get("root-popup").hidden, false);
  assert.equal(options.children.length, 4);
  await search.emit("keydown", { key: "ArrowDown" });
  await search.emit("keydown", { key: "ArrowDown" });
  assert.equal(search.getAttribute("aria-activedescendant"), "root-option-1");
  assert.equal(options.children[1].getAttribute("aria-selected"), "true");
  await search.emit("keydown", { key: "Enter" });
  assert.equal(search.value, "Margaret Hayes (b. 1961)");
  assert.equal(elements.get("root-popup").hidden, true);
  assert.equal(elements.get("fan-chart").getAttribute("aria-label"), "Ancestor fan chart for Margaret Hayes");
  await elements.get("root-back").emit("click");
  assert.equal(search.value, "Eleanor Bennett (b. 1988)");

  search.value = "no matching person";
  await search.emit("input");
  assert.equal(elements.get("root-empty").hidden, false);
  await search.emit("keydown", { key: "Enter" });
  assert.equal(search.value, "no matching person");
  await search.emit("keydown", { key: "Escape" });
  assert.equal(search.value, "Eleanor Bennett (b. 1988)");
  assert.equal(search.getAttribute("aria-expanded"), "false");

  await elements.get("root-toggle").emit("click");
  assert.equal(options.children.length, 31);
  const william = options.children.find(option => option.textContent === "William Bennett (b. 1931)");
  await options.emit("click", { target: william });
  assert.equal(search.value, "William Bennett (b. 1931)");
  await elements.get("root-back").emit("click");
  search.value = "partial";
  await search.emit("input");
  await elements.get("root-picker").emit("focusout");
  assert.equal(search.value, "Eleanor Bennett (b. 1988)");
  assert.equal(elements.get("root-popup").hidden, true);
  await search.emit("keydown", { key: "ArrowUp" });
  assert.equal(search.getAttribute("aria-activedescendant"), "root-option-30");
  await search.emit("keydown", { key: "Escape" });

  const duplicateBytes = new TextEncoder().encode([
    "0 @A@ INDI", "1 NAME Jo /Smith/", "1 BIRT", "2 DATE 1900",
    "0 @B@ INDI", "1 NAME Jo /Smith/", "1 BIRT", "2 DATE 1920"
  ].join("\n"));
  await elements.get("file-input").emit("change", { target: { files: [{ name: "duplicates.ged", arrayBuffer: async () => duplicateBytes.buffer }] } });
  search.value = "sMiTh";
  await search.emit("input");
  assert.equal(options.children.length, 2);
  await search.emit("keydown", { key: "ArrowDown" });
  await search.emit("keydown", { key: "ArrowDown" });
  await search.emit("keydown", { key: "Enter" });
  assert.equal(search.value, "Jo Smith (b. 1920)");
  await elements.get("root-back").emit("click");
  assert.equal(search.value, "Jo Smith (b. 1900)");

  await elements.get("increase").emit("click");
  let chart = elements.get("fan-chart");
  assert.ok(chart.children.some(node => node.children.some(child => child.getAttribute("fill") === "#f1f1ec")));
  assert.doesNotMatch(chart.textContent, /Unknown/);
  assert.equal(chart.querySelectorAll(".more-ancestors-control").length, 0);

  const lines = [];
  for (let index = 0; index <= 15; index++) {
    lines.push(`0 @I${index}@ INDI`, `1 NAME Ancestor${index}`);
    if (index < 15) lines.push(`1 FAMC @F${index}@`);
    if (index < 15) lines.push(`0 @F${index}@ FAM`, `1 HUSB @I${index + 1}@`);
  }
  const bytes = new TextEncoder().encode(lines.join("\n"));
  await elements.get("file-input").emit("change", { target: { files: [{ name: "test.ged", arrayBuffer: async () => bytes.buffer }] } });
  assert.equal(search.value, "Ancestor0");
  assert.equal(elements.get("root-popup").hidden, true);
  chart = elements.get("fan-chart");
  let marker = chart.querySelectorAll(".more-ancestors-control")[0];
  assert.equal(marker.getAttribute("role"), "button");
  assert.equal(marker.getAttribute("tabindex"), "0");
  assert.equal(marker.getAttribute("aria-label"), "Show one more generation");
  assert.equal(marker.children[0].getAttribute("clip-path"), "url(#more-ancestors-clip)");
  await elements.get("export-button").emit("click");
  const exportedMarker = exported.querySelectorAll(".more-ancestors-control")[0];
  assert.equal(exportedMarker.getAttribute("role"), null);
  assert.equal(exportedMarker.getAttribute("tabindex"), null);
  assert.equal(exportedMarker.children[0].getAttribute("stroke"), null);
  assert.equal(exportedMarker.children[0].getAttribute("pointer-events"), "none");
  await chart.emit("click", { target: marker.children[0], detail: 1 });
  assert.equal(elements.get("generation-count").textContent, "7");
  assert.equal(search.value, "Ancestor0");
  marker = chart.querySelectorAll(".more-ancestors-control")[0];
  await chart.emit("keydown", { target: marker, key: " " });
  assert.equal(elements.get("generation-count").textContent, "8");
  assert.equal(document.activeElement, elements.get("increase"));
  for (let index = 8; index < 14; index++) await elements.get("increase").emit("click");
  marker = chart.querySelectorAll(".more-ancestors-control")[0];
  await chart.emit("keydown", { target: marker, key: "Enter" });
  assert.equal(elements.get("generation-count").textContent, "15");
  assert.equal(elements.get("increase").disabled, true);
  assert.equal(document.activeElement, elements.get("decrease"));
  assert.doesNotMatch(chart.textContent, /Unknown/);
  const outerLabels = chart.querySelectorAll(".ring-labels").at(-1);
  assert.equal(outerLabels.getAttribute("display"), "none");
  assert.match(outerLabels.textContent, /Ancestor14/);
  const mutedMarker = chart.children.find(node => node.getAttribute("data-more-ancestors") !== null);
  assert.equal(mutedMarker.getAttribute("fill"), "#c2c9bf");
  assert.equal(mutedMarker.getAttribute("pointer-events"), "none");
  assert.equal(chart.querySelectorAll(".more-ancestors-control").length, 0);
  await chart.emit("click", { target: mutedMarker });
  await chart.emit("keydown", { target: mutedMarker, key: "Enter" });
  assert.equal(elements.get("generation-count").textContent, "15");

  await elements.get("export-button").emit("click");
  assert.equal(exported.querySelectorAll(".ring-labels").at(-1).getAttribute("display"), null);
  assert.match(exported.textContent, /Ancestor14/);
  for (let index = 0; index < 20; index++) await elements.get("zoom-in").emit("click");
  assert.equal(elements.get("zoom-reset").textContent, `${MAX_ZOOM}%`);
  assert.equal(outerLabels.getAttribute("display"), "inline");

  const ancestor = chart.querySelectorAll(".person-cell").find(cell => cell.getAttribute("aria-label")?.startsWith("Make Ancestor14"));
  await chart.emit("pointerover", { target: ancestor.children[0], pointerType: "mouse", clientX: 100, clientY: 100 });
  assert.equal(elements.get("person-card-name").textContent, "Ancestor14");
  assert.match(elements.get("person-card-relationship").textContent, /^Paternal 12th great-grandfather/);
  assert.equal(chart.lastElementChild.getAttribute("class"), "person-highlight");
  assert.equal(chart.lastElementChild.getAttribute("d"), ancestor.firstElementChild.getAttribute("d"));
  assert.equal(chart.lastElementChild.getAttribute("fill"), "none");
  assert.equal(chart.lastElementChild.getAttribute("pointer-events"), "none");
  await elements.get("export-button").emit("click");
  assert.equal(exported.querySelectorAll(".person-highlight").length, 0);
  await chart.emit("focusin", { target: ancestor });
  const rootCell = chart.querySelectorAll(".person-cell").at(-1);
  await chart.emit("pointerout", { target: ancestor.firstElementChild });
  await chart.emit("pointerover", { target: rootCell.firstElementChild, pointerType: "mouse", clientX: 100, clientY: 100 });
  assert.equal(chart.lastElementChild.tag, "circle");
  await chart.emit("pointerout", { target: rootCell.firstElementChild });
  assert.equal(chart.lastElementChild.getAttribute("d"), ancestor.firstElementChild.getAttribute("d"));
  await chart.emit("focusout", { target: ancestor });
  assert.equal(chart.querySelectorAll(".person-highlight").length, 0);
  await chart.emit("click", { target: ancestor.children[0] });
  assert.equal(search.value, "Ancestor14");
  elements.get("root-back").focus();
  await elements.get("root-back").emit("click");
  assert.equal(search.value, "Ancestor0");
  assert.equal(document.activeElement, elements.get("root-forward"));
  await elements.get("root-forward").emit("click");
  assert.equal(search.value, "Ancestor14");
  assert.equal(document.activeElement, elements.get("root-back"));
  await elements.get("root-back").emit("click");
  const keyboardAncestor = chart.querySelectorAll(".person-cell").find(cell => cell.getAttribute("aria-label")?.startsWith("Make Ancestor14"));
  await chart.emit("keydown", { target: keyboardAncestor, key: "Enter" });
  assert.equal(search.value, "Ancestor14");
  assert.equal(document.activeElement, chart.lastElementChild);

  const fullTree = [];
  for (let index = 0; index < 32767; index++) {
    fullTree.push(`0 @P${index}@ INDI`, `1 NAME Person${index}`);
    if (index < 16383) fullTree.push(`1 FAMC @F${index}@`);
  }
  for (let index = 0; index < 16383; index++) {
    fullTree.push(`0 @F${index}@ FAM`, `1 HUSB @P${index * 2 + 1}@`, `1 WIFE @P${index * 2 + 2}@`);
  }
  const fullBytes = new TextEncoder().encode(fullTree.join("\n"));
  await elements.get("file-input").emit("change", { target: { files: [{ name: "full.ged", arrayBuffer: async () => fullBytes.buffer }] } });
  assert.equal(elements.get("chart-count").textContent, "32767 people");
  assert.equal(chart.querySelectorAll(".person-cell").length, 32767);
  await elements.get("root-toggle").emit("click");
  assert.equal(options.children.length, 32767);
  search.value = "person32766";
  await search.emit("input");
  assert.equal(options.children.length, 1);
  await search.emit("keydown", { key: "Enter" });
  assert.equal(search.value, "Person32766");
  assert.equal(elements.get("chart-count").textContent, "1 person");
});

test("detects known parents beyond the outer ring, but not missing references", () => {
  const tree = parseGedcom(sampleGedcom());
  assert.equal(ancestorRows(tree, "@I0@", 4).at(-1).filter(person => parentsOf(tree, person).some(Boolean)).length, 8);
  assert.equal(ancestorRows(tree, "@I0@", 5).at(-1).filter(person => parentsOf(tree, person).some(Boolean)).length, 0);
  const incomplete = parseGedcom("0 @I@ INDI\n1 NAME Jo /Smith/\n1 FAMC @F@\n0 @F@ FAM\n1 HUSB @MISSING@");
  assert.deepEqual(parentsOf(incomplete, incomplete.people.get("@I@")), [null, null]);
  assert.deepEqual(parentsOf(incomplete, null), [null, null]);
});

test("counts distinct people in the displayed chart", () => {
  const person = { id: "@I1@" };
  assert.equal(countPeople([[person], [person, null], [{ id: "@I2@" }, null]]), 2);
});

test("collects available individual and family details, notes and source citations", () => {
  const tree = parseGedcom([
    "0 @I1@ INDI", "1 NAME Jo /Smith/", "1 SEX F", "1 BIRT", "2 SOUR @S1@", "3 PAGE p. 3", "2 DATE 12 MAR 1901", "2 PLAC York",
    "1 OCCU Teacher", "2 DATE 1930", "2 PLAC Leeds", "1 OCCU Writer", "1 RESI", "2 PLAC London",
    "1 BURI", "2 DATE 1980", "2 PLAC York", "1 FAMC @P@", "1 FAMS @F@",
    "1 NOTE First line", "2 CONT Second line", "1 NOTE @N1@", "1 SOUR Local register",
    "0 @I2@ INDI", "1 NAME Pat /Smith/", "0 @I3@ INDI", "1 NAME Alex /Smith/", "0 @I4@ INDI", "1 NAME Robin /Jones/",
    "0 @P@ FAM", "1 HUSB @I4@", "1 CHIL @I1@",
    "0 @F@ FAM", "1 HUSB @I2@", "1 WIFE @I1@", "1 CHIL @I3@", "1 MARR", "2 DATE 1920", "2 PLAC York",
    "0 @N1@ NOTE Shared note", "1 CONT continued",
    "0 @S1@ SOUR", "1 TITL Birth register", "1 AUTH Archive"
  ].join("\n"));
  const details = Object.fromEntries(personDetails(tree, tree.people.get("@I1@")).map(({ label, text }) => [label, text]));
  assert.deepEqual(details, {
    Born: "12 MAR 1901 · York",
    Sex: "Female",
    Occupation: "Teacher · 1930 · Leeds\nWriter",
    Residence: "London",
    Burial: "1980 · York",
    Parents: "Robin Jones",
    Partners: "Pat Smith",
    Children: "Alex Smith",
    Marriage: "1920 · York",
    Notes: "First line\nSecond line\nShared note\ncontinued",
    Sources: "Birth register · Archive · p. 3\nLocal register"
  });
  assert.equal(tree.people.get("@I1@").birth, "12 MAR 1901");
});

test("does not display absent details and infers spouse families from family records", () => {
  const tree = parseGedcom("0 @I1@ INDI\n1 NAME Jo /Smith/\n0 @I2@ INDI\n1 NAME Pat /Jones/\n0 @F@ FAM\n1 HUSB @I1@\n1 WIFE @I2@");
  assert.deepEqual(personDetails(tree, tree.people.get("@I1@")), [{ label: "Partners", text: "Pat Jones" }]);
  const alone = parseGedcom("0 @I@ INDI\n1 NAME Alone");
  assert.deepEqual(personDetails(alone, alone.people.get("@I@")), []);
});

test("describes each ancestor position relative to the selected root", () => {
  assert.equal(ancestorRelationship(0, 0), "Starting person");
  assert.equal(ancestorRelationship(1, 0), "Father");
  assert.equal(ancestorRelationship(1, 1), "Mother");
  assert.equal(ancestorRelationship(2, 2), "Maternal grandfather · Mother's father");
  assert.equal(ancestorRelationship(3, 2), "Paternal great-grandfather · Father's mother's father");
  assert.equal(ancestorRelationship(4, 15), "Maternal 2nd great-grandmother · Mother's mother's mother's mother");
  assert.equal(ancestorRelationship(7, 0), "Paternal 5th great-grandfather · Father's father's father's father's father's father's father");
});

test("navigates root history and clears the forward path after a new selection", () => {
  const history = new RootHistory("a");
  assert.equal(history.canGoBack, false);
  assert.equal(history.canGoForward, false);
  history.visit("b");
  history.visit("c");
  history.visit("c");
  assert.equal(history.back(), "b");
  assert.equal(history.back(), "a");
  assert.equal(history.back(), "a");
  assert.equal(history.forward(), "b");
  history.visit("d");
  assert.equal(history.canGoForward, false);
  assert.equal(history.back(), "b");
  assert.equal(history.forward(), "d");
  assert.equal(history.forward(), "d");
});
