"use strict";

const MAX_GENERATIONS = 15;
const MAX_ZOOM = 102400;

function parseGedcom(text) {
  const people = new Map();
  const families = new Map();
  const notes = new Map();
  const sources = new Map();
  let record = null;
  let kind = "";
  let event = null;
  let lastField = null;
  let citation = null;

  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/)) {
    const match = rawLine.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?([^\s]+)(?:\s(.*))?$/);
    if (!match) continue;
    const level = Number(match[1]);
    const id = match[2];
    const tag = match[3].toUpperCase();
    const value = match[4] || "";
    if (level === 0) {
      event = null;
      lastField = null;
      citation = null;
      record = null;
      kind = tag;
      if (id && tag === "INDI") {
        record = { id, name: "", birth: "", birthPlace: "", death: "", deathPlace: "", sex: "", childFamilies: [], spouseFamilies: [], occupations: [], residences: [], burials: [], notes: [], sources: [] };
        people.set(id, record);
      } else if (id && tag === "FAM") {
        record = { id, husband: "", wife: "", children: [], marriages: [] };
        families.set(id, record);
      } else if (id && tag === "NOTE") {
        record = { text: value };
        notes.set(id, record);
        lastField = { target: record, key: "text", level, preserveLines: true };
      } else if (id && tag === "SOUR") {
        record = { title: "", author: "" };
        sources.set(id, record);
      }
      continue;
    }
    if (!record) continue;
    if ((tag === "CONT" || tag === "CONC") && lastField && level > lastField.level) {
      lastField.target[lastField.key] += (tag === "CONT" ? (lastField.preserveLines ? "\n" : " ") : "") + value;
      continue;
    }
    lastField = null;
    if (citation && level <= citation.level) citation = null;
    if (level === 1) {
      event = null;
      if (kind === "INDI") {
        if (tag === "NAME") { record.name = value; lastField = { target: record, key: "name", level }; }
        if (tag === "SEX") record.sex = value.trim();
        if (tag === "FAMC") record.childFamilies.push(value.trim());
        if (tag === "FAMS") record.spouseFamilies.push(value.trim());
        if (tag === "BIRT" || tag === "DEAT") {
          event = { target: record, dateKey: tag === "BIRT" ? "birth" : "death", placeKey: tag === "BIRT" ? "birthPlace" : "deathPlace" };
        }
        const eventLists = { OCCU: "occupations", RESI: "residences", BURI: "burials" };
        if (eventLists[tag]) {
          const item = { value, date: "", place: "" };
          record[eventLists[tag]].push(item);
          event = { target: item, dateKey: "date", placeKey: "place" };
          lastField = { target: item, key: "value", level };
        }
      } else if (kind === "FAM") {
        if (tag === "HUSB") record.husband = value.trim();
        if (tag === "WIFE") record.wife = value.trim();
        if (tag === "CHIL") record.children.push(value.trim());
        if (tag === "MARR") {
          const item = { value: "", date: "", place: "" };
          record.marriages.push(item);
          event = { target: item, dateKey: "date", placeKey: "place" };
        }
      } else if (kind === "SOUR" && (tag === "TITL" || tag === "AUTH")) {
        const key = tag === "TITL" ? "title" : "author";
        record[key] = value;
        lastField = { target: record, key, level, preserveLines: true };
      }
    } else if (level === 2 && (tag === "DATE" || tag === "PLAC") && event && !citation) {
      const key = tag === "DATE" ? event.dateKey : event.placeKey;
      event.target[key] = value;
      lastField = { target: event.target, key, level };
    }
    if (kind === "INDI" && tag === "NOTE" && (level === 1 || (level === 2 && !citation))) {
      const item = { text: value };
      record.notes.push(item);
      lastField = { target: item, key: "text", level, preserveLines: true };
    }
    if (kind === "INDI" && tag === "SOUR" && (level === 1 || (level === 2 && !citation))) {
      const item = { reference: value.trim(), page: "" };
      record.sources.push(item);
      citation = { item, level };
      lastField = { target: item, key: "reference", level, preserveLines: true };
    } else if (citation && tag === "PAGE" && level === citation.level + 1) {
      citation.item.page = value;
      lastField = { target: citation.item, key: "page", level, preserveLines: true };
    }
  }
  if (!people.size) throw new Error("No people found in this file. Please choose a valid GEDCOM file.");
  for (const family of families.values()) {
    for (const childId of family.children) {
      const child = people.get(childId);
      if (child && !child.childFamilies.includes(family.id)) child.childFamilies.push(family.id);
    }
    for (const parentId of [family.husband, family.wife]) {
      const parent = people.get(parentId);
      if (parent && !parent.spouseFamilies.includes(family.id)) parent.spouseFamilies.push(family.id);
    }
  }
  return { people, families, notes, sources };
}

function displayName(person) {
  return person.name.replace(/\//g, "").replace(/\s+/g, " ").trim() || "Unnamed person";
}

function ancestorRelationship(generation, index) {
  if (generation === 0) return "Starting person";
  const path = index.toString(2).padStart(generation, "0").split("").map(bit => bit === "0" ? "father" : "mother");
  if (generation === 1) return path[0] === "father" ? "Father" : "Mother";
  const branch = path[0] === "father" ? "Paternal" : "Maternal";
  const ancestor = path[path.length - 1] === "father" ? "grandfather" : "grandmother";
  const greats = generation - 2;
  const suffix = greats % 100 >= 11 && greats % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[greats % 10] || "th");
  const prefix = greats === 0 ? "" : greats === 1 ? "great-" : `${greats}${suffix} great-`;
  const route = path.map((role, position) => position === 0 ? role[0].toUpperCase() + role.slice(1) : role).join("'s ");
  return `${branch} ${prefix}${ancestor} · ${route}`;
}

function personDetails(tree, person) {
  const details = [];
  const add = (label, values) => {
    const text = [...new Set(values.filter(Boolean))].join("\n");
    if (text) details.push({ label, text });
  };
  const eventText = item => [item.value, item.date, item.place].filter(Boolean).join(" · ");
  add("Born", [[person.birth, person.birthPlace].filter(Boolean).join(" · ")]);
  add("Died", [[person.death, person.deathPlace].filter(Boolean).join(" · ")]);
  add("Sex", [{ M: "Male", F: "Female", U: "Unknown" }[person.sex] || person.sex]);
  add("Occupation", person.occupations.map(eventText));
  add("Residence", person.residences.map(eventText));
  add("Burial", person.burials.map(eventText));

  const parentFamilies = person.childFamilies.map(id => tree.families.get(id)).filter(Boolean);
  const spouseFamilies = person.spouseFamilies.map(id => tree.families.get(id)).filter(Boolean);
  const names = ids => ids.map(id => tree.people.get(id)).filter(Boolean).map(displayName);
  add("Parents", names(parentFamilies.flatMap(family => [family.husband, family.wife]).filter(id => id !== person.id)));
  add("Partners", names(spouseFamilies.flatMap(family => [family.husband, family.wife]).filter(id => id !== person.id)));
  add("Children", names(spouseFamilies.flatMap(family => family.children)));
  add("Marriage", spouseFamilies.flatMap(family => family.marriages.map(eventText)));
  add("Notes", person.notes.map(note => tree.notes.get(note.text.trim())?.text || note.text));
  add("Sources", person.sources.map(citation => {
    const source = tree.sources.get(citation.reference);
    const description = source ? [source.title, source.author].filter(Boolean).join(" · ") || citation.reference : citation.reference;
    return [description, citation.page].filter(Boolean).join(" · ");
  }));
  return details;
}

function year(date) {
  const match = date.match(/\b\d{4}\b/);
  return match ? match[0] : "";
}

function dateLabel(person) {
  const birth = year(person.birth);
  const death = year(person.death);
  return birth || death ? `${birth || "?"} – ${death || ""}` : "";
}

function parentsOf(tree, person) {
  const family = person && person.childFamilies.map(id => tree.families.get(id)).find(Boolean);
  return family ? [tree.people.get(family.husband) || null, tree.people.get(family.wife) || null] : [null, null];
}

function ancestorRows(tree, rootId, generations) {
  const rows = [[tree.people.get(rootId) || null]];
  for (let generation = 1; generation < generations; generation++) {
    const row = [];
    for (const person of rows[generation - 1]) {
      row.push(...parentsOf(tree, person));
    }
    rows.push(row);
  }
  return rows;
}

function countPeople(rows) {
  return new Set(rows.flat().filter(Boolean).map(person => person.id)).size;
}

function labelsFit(arcWidth, ringWidth, scale) {
  return arcWidth * scale >= 12 && ringWidth * scale >= 22;
}

class RootHistory {
  constructor(id) {
    this.entries = [id];
    this.index = 0;
  }

  get current() { return this.entries[this.index]; }
  get canGoBack() { return this.index > 0; }
  get canGoForward() { return this.index < this.entries.length - 1; }

  visit(id) {
    if (id === this.current) return;
    this.entries.splice(this.index + 1);
    this.entries.push(id);
    this.index++;
  }

  back() {
    if (this.canGoBack) this.index--;
    return this.current;
  }

  forward() {
    if (this.canGoForward) this.index++;
    return this.current;
  }
}

function sampleGedcom() {
  const names = [
    "Eleanor /Bennett/", "James /Bennett/", "Margaret /Hayes/", "William /Bennett/", "Clara /Morgan/", "Thomas /Hayes/", "Rose /Fletcher/",
    "George /Bennett/", "Alice /Parker/", "Henry /Morgan/", "Edith /Reed/", "Arthur /Hayes/", "Florence /Brooks/", "Edward /Fletcher/", "Violet /Ward/",
    "Samuel /Bennett/", "Mary /Collins/", "Charles /Parker/", "Elizabeth /Hill/", "Frederick /Morgan/", "Mabel /Turner/", "Joseph /Reed/", "Anne /Cooper/",
    "Walter /Hayes/", "Ada /Price/", "Albert /Brooks/", "Lucy /Bell/", "Frank /Fletcher/", "Elsie /Wood/", "Robert /Ward/", "Grace /Evans/"
  ];
  const years = [1988, 1958, 1961, 1931, 1933, 1934, 1936, 1903, 1907, 1905, 1909, 1907, 1910, 1908, 1912, 1876, 1880, 1881, 1884, 1878, 1882, 1883, 1886, 1879, 1883, 1885, 1887, 1880, 1885, 1884, 1889];
  const lines = ["0 HEAD", "1 CHAR UTF-8"];
  names.forEach((name, index) => {
    lines.push(`0 @I${index}@ INDI`, `1 NAME ${name}`, "1 BIRT", `2 DATE ${years[index]}`);
    if (index < 15) lines.push(`1 FAMC @F${index}@`);
  });
  for (let index = 0; index < 15; index++) lines.push(`0 @F${index}@ FAM`, `1 HUSB @I${index * 2 + 1}@`, `1 WIFE @I${index * 2 + 2}@`, `1 CHIL @I${index}@`);
  lines.push("0 TRLR");
  return lines.join("\n");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { MAX_ZOOM, parseGedcom, displayName, dateLabel, parentsOf, ancestorRows, countPeople, labelsFit, ancestorRelationship, personDetails, RootHistory, sampleGedcom };
}

if (typeof document !== "undefined") {
  const svgNS = "http://www.w3.org/2000/svg";
  const elements = Object.fromEntries(["file-input", "drop-zone", "file-name", "file-detail", "error-message", "root-picker", "root-search", "root-toggle", "root-popup", "root-options", "root-empty", "root-history", "root-back", "root-forward", "generation-label", "generation-count", "decrease", "increase", "fan-chart", "chart-container", "chart-count", "zoom-in", "zoom-out", "zoom-reset", "settings-panel", "settings-intro", "settings-content", "settings-toggle", "export-button", "person-card", "person-card-name", "person-card-relationship", "person-card-details"].map(id => [id, document.getElementById(id)]));
  let tree = parseGedcom(sampleGedcom());
  let rootHistory = new RootHistory("@I0@");
  let generations = 5;
  let zoom = 100;
  let activeCell = null;
  let cardHideTimer = null;
  let hoveredCell = null;
  let focusedCell = null;
  let highlightedCell = null;
  let highlight = null;
  const personCells = new WeakMap();
  let labelLayers = [];
  let rootChoices = [];
  let rootMatches = [];
  let activeRootIndex = -1;
  let selectedRootIndex = -1;

  function updateHistoryButtons() {
    elements["root-back"].disabled = !rootHistory.canGoBack;
    elements["root-forward"].disabled = !rootHistory.canGoForward;
    elements["root-back"].hidden = !rootHistory.canGoBack;
    elements["root-forward"].hidden = !rootHistory.canGoForward;
    elements["root-history"].hidden = !rootHistory.canGoBack && !rootHistory.canGoForward;
  }

  function selectRoot(id, recordHistory = true, focusRoot = false) {
    if (recordHistory) rootHistory.visit(id);
    closeRootOptions();
    updateHistoryButtons();
    renderChart();
    if (focusRoot) elements["fan-chart"].lastElementChild.focus();
  }

  function showNextGeneration(focusControl = false) {
    if (generations >= MAX_GENERATIONS) return;
    generations++;
    renderChart();
    if (focusControl) {
      const control = elements["settings-content"].hidden ? elements["chart-container"] : generations < MAX_GENERATIONS ? elements.increase : elements.decrease;
      control.focus();
    }
  }

  function setZoom(value, anchorX, anchorY) {
    const viewport = elements["chart-container"];
    const x = anchorX ?? viewport.clientWidth / 2;
    const y = anchorY ?? viewport.clientHeight / 2;
    const chartX = (viewport.scrollLeft + x) / zoom;
    const chartY = (viewport.scrollTop + y) / zoom;
    zoom = Math.max(100, Math.min(MAX_ZOOM, value));
    elements["fan-chart"].style.width = `${zoom}%`;
    viewport.scrollLeft = chartX * zoom - x;
    viewport.scrollTop = chartY * zoom - y;
    elements["zoom-reset"].textContent = `${Math.round(zoom)}%`;
    elements["zoom-out"].disabled = zoom === 100;
    elements["zoom-in"].disabled = zoom === MAX_ZOOM;
    viewport.classList.toggle("can-pan", zoom > 100);
    updateLabelVisibility();
    hidePersonCard();
  }

  function hidePersonCard() {
    clearTimeout(cardHideTimer);
    elements["person-card"].hidden = true;
    activeCell = null;
  }

  function scheduleHidePersonCard() {
    clearTimeout(cardHideTimer);
    cardHideTimer = setTimeout(hidePersonCard, 300);
  }

  function showPersonCard(person, cell, relationship, x, y) {
    const card = elements["person-card"];
    clearTimeout(cardHideTimer);
    if (activeCell !== cell) {
      elements["person-card-name"].textContent = displayName(person);
      elements["person-card-relationship"].textContent = relationship;
      const list = elements["person-card-details"];
      list.replaceChildren();
      for (const detail of personDetails(tree, person)) {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = detail.label;
        description.textContent = detail.text;
        row.append(term, description);
        list.append(row);
      }
    }
    activeCell = cell;
    card.hidden = false;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const left = x + 8 + width > window.innerWidth - 8 ? x - width - 8 : x + 8;
    const top = y + 8 + height > window.innerHeight - 8 ? y - height - 8 : y + 8;
    card.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    card.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
  }

  function makePersonCell(person, relationship, isRoot = false, moreAncestors = false) {
    const label = (isRoot ? `${displayName(person)}, starting person` : `Make ${displayName(person)} the starting person`) + (moreAncestors ? ", more ancestors available" : "");
    const cell = svgElement("g", { class: "person-cell", tabindex: "0", role: "button", "aria-label": label, "aria-describedby": "person-card" });
    personCells.set(cell, { person, relationship, isRoot });
    return cell;
  }

  function personCell(target) {
    return target instanceof Element ? target.closest(".person-cell") : null;
  }

  function updateCellHighlight() {
    const cell = hoveredCell || focusedCell;
    if (cell === highlightedCell) return;
    if (highlight) highlight.remove();
    highlightedCell = cell;
    highlight = null;
    if (!cell) return;
    highlight = cell.firstElementChild.cloneNode(false);
    highlight.setAttribute("class", "person-highlight");
    highlight.setAttribute("fill", "none");
    highlight.setAttribute("stroke", "#486c51");
    highlight.setAttribute("stroke-width", cell.style.getPropertyValue("--cell-highlight-width") || "4");
    highlight.setAttribute("pointer-events", "none");
    highlight.setAttribute("aria-hidden", "true");
    elements["fan-chart"].append(highlight);
  }

  function showAtCell(cell) {
    const { person, relationship } = personCells.get(cell);
    const rect = cell.getBoundingClientRect();
    showPersonCard(person, cell, relationship, rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  function updateLabelVisibility() {
    const scale = elements["fan-chart"].getBoundingClientRect().width / 1000;
    for (const layer of labelLayers) {
      layer.element.setAttribute("display", generations <= 8 || labelsFit(layer.arcWidth, layer.ringWidth, scale) ? "inline" : "none");
    }
  }

  function svgElement(tag, attributes = {}, text = "") {
    const element = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text) element.textContent = text;
    return element;
  }

  function point(radius, angle) {
    return [500 + radius * Math.cos(angle), 515 + radius * Math.sin(angle)];
  }

  function sector(inner, outer, start, end) {
    const a = point(outer, start), b = point(outer, end), c = point(inner, end), d = point(inner, start);
    return `M ${a[0]} ${a[1]} A ${outer} ${outer} 0 0 1 ${b[0]} ${b[1]} L ${c[0]} ${c[1]} A ${inner} ${inner} 0 0 0 ${d[0]} ${d[1]} Z`;
  }

  function rootLabel(person) {
    const birthYear = year(person.birth);
    return `${displayName(person)}${birthYear ? ` (b. ${birthYear})` : ""}`;
  }

  function closeRootOptions() {
    elements["root-popup"].hidden = true;
    elements["root-search"].setAttribute("aria-expanded", "false");
    elements["root-toggle"].setAttribute("aria-expanded", "false");
    elements["root-search"].removeAttribute("aria-activedescendant");
    elements["root-search"].value = rootLabel(tree.people.get(rootHistory.current));
    elements["root-options"].replaceChildren();
    elements["root-empty"].hidden = true;
    rootMatches = [];
    activeRootIndex = -1;
    selectedRootIndex = -1;
  }

  function populateRoots() {
    rootChoices = [...tree.people.values()].map(person => {
      const name = displayName(person);
      const label = rootLabel(person);
      return { id: person.id, name, label, search: label.toLocaleLowerCase() };
    }).sort((a, b) => a.name.localeCompare(b.name));
    closeRootOptions();
  }

  function showRootOptions(query) {
    const search = query.trim().toLocaleLowerCase();
    rootMatches = rootChoices.filter(choice => choice.search.includes(search));
    activeRootIndex = -1;
    selectedRootIndex = rootMatches.findIndex(choice => choice.id === rootHistory.current);
    const fragment = document.createDocumentFragment();
    rootMatches.forEach((choice, index) => {
      const option = document.createElement("div");
      option.setAttribute("class", "root-option");
      option.setAttribute("id", `root-option-${index}`);
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === selectedRootIndex));
      option.setAttribute("data-index", index);
      option.textContent = choice.label;
      fragment.append(option);
    });
    elements["root-options"].replaceChildren(fragment);
    elements["root-empty"].hidden = rootMatches.length > 0;
    elements["root-popup"].hidden = false;
    elements["root-popup"].scrollTop = 0;
    elements["root-search"].setAttribute("aria-expanded", "true");
    elements["root-toggle"].setAttribute("aria-expanded", "true");
    elements["root-search"].removeAttribute("aria-activedescendant");
  }

  function moveRootOption(index) {
    if (!rootMatches.length) return;
    const options = elements["root-options"].children;
    const previousIndex = activeRootIndex >= 0 ? activeRootIndex : selectedRootIndex;
    if (previousIndex >= 0) {
      options[previousIndex].removeAttribute("data-active");
      options[previousIndex].setAttribute("aria-selected", "false");
    }
    activeRootIndex = Math.max(0, Math.min(rootMatches.length - 1, index));
    const option = options[activeRootIndex];
    option.setAttribute("data-active", "true");
    option.setAttribute("aria-selected", "true");
    elements["root-search"].setAttribute("aria-activedescendant", `root-option-${activeRootIndex}`);
    option.scrollIntoView({ block: "nearest" });
  }

  function chooseRootOption(index) {
    selectRoot(rootMatches[index].id);
    elements["root-search"].select();
  }

  function renderChart() {
    const svg = elements["fan-chart"];
    hidePersonCard();
    hoveredCell = null;
    focusedCell = null;
    highlightedCell = null;
    highlight = null;
    svg.replaceChildren();
    labelLayers = [];
    svg.setAttribute("aria-label", `Ancestor fan chart for ${displayName(tree.people.get(rootHistory.current))}`);
    svg.append(svgElement("desc", { id: "svg-description" }, `${generations} generations of ancestors, starting with the selected person in the center. Dots beyond the outer ring indicate more ancestors.`));
    svg.append(svgElement("rect", { width: 1000, height: 620, fill: "#ffffff" }));
    const rows = ancestorRows(tree, rootHistory.current, generations);
    const radius = 420, rootRadius = 62;
    const ringWidth = (radius - rootRadius) / (generations - 1);
    const colors = [["#d6e1ce", "#c5d5bd", "#b8cdb1", "#a9c2a4"], ["#eed8c3", "#e7c9b0", "#dfbba2", "#d9af96"]];
    for (let generation = 1; generation < rows.length; generation++) {
      const row = rows[generation];
      const inner = rootRadius + (generation - 1) * ringWidth;
      const outer = inner + ringWidth;
      const arcWidth = (inner + outer) / 2 * Math.PI / row.length;
      const strokeWidth = Math.min(generation >= 6 ? 1.2 : 3, inner * Math.PI / row.length * 0.3);
      const labels = svgElement("g", { "pointer-events": "none", "text-anchor": "middle", fill: "#35483a", "font-family": "Georgia, serif", class: "ring-labels" });
      labelLayers.push({ element: labels, arcWidth, ringWidth });
      const dots = [];
      if (generation >= 8) {
        svg.append(svgElement("path", { d: sector(inner, outer, Math.PI, 2 * Math.PI), fill: "#f1f1ec", stroke: "#fff", "stroke-width": strokeWidth }));
        const dividers = [];
        for (let index = 1; index < row.length; index++) {
          const angle = Math.PI + Math.PI * index / row.length;
          const [x1, y1] = point(inner, angle);
          const [x2, y2] = point(outer, angle);
          dividers.push(`M ${x1} ${y1} L ${x2} ${y2}`);
        }
        svg.append(svgElement("path", { d: dividers.join(" "), fill: "none", stroke: "#fff", "stroke-width": strokeWidth, "pointer-events": "none" }));
      }
      row.forEach((person, index) => {
        if (!person && generation >= 8) return;
        const start = Math.PI + Math.PI * index / row.length;
        const end = Math.PI + Math.PI * (index + 1) / row.length;
        const branch = index < row.length / 2 ? 0 : 1;
        const path = svgElement("path", { d: sector(inner, outer, start, end), fill: person ? colors[branch][(generation - 1) % 4] : "#f1f1ec", stroke: "#fff", "stroke-width": strokeWidth });
        const moreAncestors = generation === rows.length - 1 && parentsOf(tree, person).some(Boolean);
        const cell = person ? makePersonCell(person, ancestorRelationship(generation, index), false, moreAncestors) : svgElement("g");
        if (person) cell.style.setProperty("--cell-highlight-width", Math.min(4, arcWidth * 0.3));
        cell.append(path);

        const angle = (start + end) / 2;
        if (person) {
          const [x, y] = point((inner + outer) / 2, angle);
          let rotation = angle * 180 / Math.PI;
          if (rotation > 90 && rotation < 270) rotation += 180;
          const transform = `translate(${x} ${y}) rotate(${rotation})`;
          const name = displayName(person);
          const maxLength = generation >= 4 ? 15 : 19;
          const display = name.length > maxLength ? `${name.slice(0, maxLength - 1).trimEnd()}…` : name;
          const fontSize = generations <= 8 ? Math.min(generation >= 4 ? 11 : 13, Math.max(6, arcWidth - 3)) : Math.min(generation >= 4 ? 11 : 13, arcWidth * 0.65);
          const date = dateLabel(person);
          const showDate = date && arcWidth >= 25;
          const nameAttributes = { transform, y: showDate ? -3 : fontSize * 0.35, "font-size": fontSize };
          if (display.length * fontSize * 0.6 > ringWidth - 8) {
            nameAttributes.textLength = ringWidth - 8;
            nameAttributes.lengthAdjust = "spacingAndGlyphs";
          }
          labels.append(svgElement("text", nameAttributes, display));
          if (showDate) {
            const dateAttributes = { transform, y: 12, "font-size": 9, fill: "#6d7f6d", "font-family": "Arial, sans-serif" };
            if (date.length * 9 * 0.6 > ringWidth - 8) {
              dateAttributes.textLength = ringWidth - 8;
              dateAttributes.lengthAdjust = "spacingAndGlyphs";
            }
            labels.append(svgElement("text", dateAttributes, date));
          }
        }
        svg.append(cell);
        if (moreAncestors) {
          const [dotX, dotY] = point(outer + 12, angle);
          const dotRadius = Math.min(2.4, (outer + 12) * Math.PI / row.length / 8);
          for (const offset of [-1, 0, 1]) {
            const distance = offset * dotRadius * 2.7;
            const x = dotX - Math.sin(angle) * distance;
            const y = dotY + Math.cos(angle) * distance;
            dots.push(`M ${x - dotRadius} ${y} a ${dotRadius} ${dotRadius} 0 1 0 ${2 * dotRadius} 0 a ${dotRadius} ${dotRadius} 0 1 0 ${-2 * dotRadius} 0`);
          }
        }
      });
      svg.append(labels);
      if (dots.length) {
        const path = svgElement("path", { d: dots.join(" "), fill: generations < MAX_GENERATIONS ? "#82977e" : "#c2c9bf", "aria-hidden": "true" });
        if (generations < MAX_GENERATIONS) {
          const clip = svgElement("clipPath", { id: "more-ancestors-clip" });
          clip.append(svgElement("path", { d: `M 0 0 H 1000 V 620 H 0 Z M ${500 - outer} 515 A ${outer} ${outer} 0 0 1 ${500 + outer} 515 Z`, "clip-rule": "evenodd" }));
          const defs = svgElement("defs");
          defs.append(clip);
          svg.append(defs);
          const control = svgElement("g", { class: "more-ancestors-control", tabindex: "0", role: "button", "aria-label": "Show one more generation", "data-more-ancestors": "" });
          path.setAttribute("stroke", "transparent");
          path.setAttribute("stroke-width", "16");
          path.setAttribute("vector-effect", "non-scaling-stroke");
          path.setAttribute("pointer-events", "all");
          path.setAttribute("clip-path", "url(#more-ancestors-clip)");
          control.append(path);
          svg.append(control);
        } else {
          path.setAttribute("pointer-events", "none");
          path.setAttribute("data-more-ancestors", "");
          svg.append(path);
        }
      }
    }
    const root = rows[0][0];
    const rootCell = makePersonCell(root, ancestorRelationship(0, 0), true);
    rootCell.append(svgElement("circle", { cx: 500, cy: 515, r: rootRadius, fill: "#345544", stroke: "#fff", "stroke-width": 4 }));
    const rootName = displayName(root);
    const words = rootName.split(" ");
    const rootFirst = words.length > 1 ? words.slice(0, -1).join(" ") : rootName;
    const rootLast = words.length > 1 ? words[words.length - 1] : "";
    const first = rootFirst.length > 16 ? `${rootFirst.slice(0, 15)}…` : rootFirst;
    const last = rootLast.length > 16 ? `${rootLast.slice(0, 15)}…` : rootLast;
    rootCell.append(svgElement("text", { x: 500, y: last ? 508 : 519, "text-anchor": "middle", fill: "#fff", "font-family": "Georgia, serif", "font-size": 16 }, first));
    if (last) rootCell.append(svgElement("text", { x: 500, y: 528, "text-anchor": "middle", fill: "#fff", "font-family": "Georgia, serif", "font-size": 16 }, last));
    if (dateLabel(root)) rootCell.append(svgElement("text", { x: 500, y: last ? 545 : 539, "text-anchor": "middle", fill: "#c5d5c1", "font-family": "Arial, sans-serif", "font-size": 9 }, dateLabel(root)));
    svg.append(rootCell);
    updateLabelVisibility();
    const count = countPeople(rows);
    elements["chart-count"].textContent = `${count} ${count === 1 ? "person" : "people"}`;
    elements["generation-label"].textContent = `${generations} generations`;
    elements["generation-count"].textContent = generations;
    elements.decrease.disabled = generations <= 2;
    elements.increase.disabled = generations >= MAX_GENERATIONS;
  }

  async function loadFile(file) {
    if (!file) return;
    elements["error-message"].hidden = true;
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
      const text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
      const parsed = parseGedcom(text);
      tree = parsed;
      const rootId = tree.people.keys().next().value;
      rootHistory = new RootHistory(rootId);
      populateRoots();
      updateHistoryButtons();
      elements["file-name"].textContent = file.name;
      elements["file-detail"].textContent = `${tree.people.size} ${tree.people.size === 1 ? "person" : "people"} in your tree`;
      renderChart();
    } catch (error) {
      elements["error-message"].textContent = error instanceof TypeError ? "This file could not be decoded. Please use a UTF-8 or UTF-16 GEDCOM file." : error.message;
      elements["error-message"].hidden = false;
    }
    elements["file-input"].value = "";
  }

  elements["file-input"].addEventListener("change", event => loadFile(event.target.files[0]));
  for (const eventName of ["dragenter", "dragover"]) elements["drop-zone"].addEventListener(eventName, event => { event.preventDefault(); elements["drop-zone"].classList.add("dragging"); });
  for (const eventName of ["dragleave", "drop"]) elements["drop-zone"].addEventListener(eventName, event => { event.preventDefault(); elements["drop-zone"].classList.remove("dragging"); });
  elements["drop-zone"].addEventListener("drop", event => loadFile(event.dataTransfer.files[0]));
  elements["root-search"].addEventListener("focus", event => event.target.select());
  elements["root-search"].addEventListener("input", event => showRootOptions(event.target.value));
  elements["root-search"].addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (elements["root-popup"].hidden) showRootOptions("");
      const next = activeRootIndex < 0 ? (event.key === "ArrowDown" ? 0 : rootMatches.length - 1) : activeRootIndex + (event.key === "ArrowDown" ? 1 : -1);
      moveRootOption(next);
    } else if (event.key === "Enter" && !elements["root-popup"].hidden && rootMatches.length) {
      event.preventDefault();
      chooseRootOption(activeRootIndex < 0 ? 0 : activeRootIndex);
    } else if (event.key === "Escape" && !elements["root-popup"].hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeRootOptions();
    }
  });
  elements["root-toggle"].addEventListener("mousedown", event => event.preventDefault());
  elements["root-toggle"].addEventListener("click", () => {
    if (elements["root-popup"].hidden) {
      elements["root-search"].focus();
      showRootOptions("");
    } else {
      closeRootOptions();
      elements["root-search"].focus();
      elements["root-search"].select();
    }
  });
  elements["root-options"].addEventListener("mousedown", event => event.preventDefault());
  elements["root-options"].addEventListener("click", event => {
    const option = event.target instanceof Element ? event.target.closest(".root-option") : null;
    if (option) chooseRootOption(Number(option.getAttribute("data-index")));
  });
  elements["root-picker"].addEventListener("focusout", event => {
    if (!elements["root-picker"].contains(event.relatedTarget)) closeRootOptions();
  });
  document.addEventListener("pointerdown", event => {
    if (!elements["root-picker"].contains(event.target) && !elements["root-popup"].hidden) closeRootOptions();
  });
  elements["settings-toggle"].addEventListener("click", () => {
    const collapsed = !elements["settings-content"].hidden;
    if (collapsed) closeRootOptions();
    elements["settings-content"].hidden = collapsed;
    elements["settings-intro"].hidden = collapsed;
    elements["settings-toggle"].setAttribute("aria-expanded", String(!collapsed));
    elements["settings-toggle"].setAttribute("aria-label", collapsed ? "Expand settings" : "Collapse settings");
    elements["settings-panel"].parentElement.classList.toggle("settings-collapsed", collapsed);
    updateLabelVisibility();
    hidePersonCard();
  });
  elements["root-back"].addEventListener("click", () => {
    const focused = document.activeElement === elements["root-back"];
    selectRoot(rootHistory.back(), false);
    if (focused && elements["root-back"].hidden) elements["root-forward"].focus();
  });
  elements["root-forward"].addEventListener("click", () => {
    const focused = document.activeElement === elements["root-forward"];
    selectRoot(rootHistory.forward(), false);
    if (focused && elements["root-forward"].hidden) elements["root-back"].focus();
  });
  const chart = elements["fan-chart"];
  chart.addEventListener("pointerover", event => {
    const cell = personCell(event.target);
    if (!cell || personCell(event.relatedTarget) === cell || event.pointerType === "touch") return;
    hoveredCell = cell;
    updateCellHighlight();
    const { person, relationship } = personCells.get(cell);
    showPersonCard(person, cell, relationship, event.clientX, event.clientY);
  });
  chart.addEventListener("pointermove", event => {
    const cell = personCell(event.target);
    if (!cell || activeCell !== cell || event.pointerType === "touch") return;
    const { person, relationship } = personCells.get(cell);
    showPersonCard(person, cell, relationship, event.clientX, event.clientY);
  });
  chart.addEventListener("pointerout", event => {
    const cell = personCell(event.target);
    if (!cell || personCell(event.relatedTarget) === cell) return;
    if (hoveredCell === cell) {
      hoveredCell = null;
      updateCellHighlight();
    }
    if (document.activeElement !== cell && activeCell === cell) scheduleHidePersonCard();
  });
  chart.addEventListener("focusin", event => {
    const cell = personCell(event.target);
    if (cell) {
      focusedCell = cell;
      updateCellHighlight();
      showAtCell(cell);
    }
  });
  chart.addEventListener("focusout", event => {
    const cell = personCell(event.target);
    if (cell && focusedCell === cell) {
      focusedCell = null;
      updateCellHighlight();
    }
    if (cell && activeCell === cell && !elements["person-card"].contains(event.relatedTarget)) hidePersonCard();
  });
  chart.addEventListener("click", event => {
    if (event.target instanceof Element && event.target.closest(".more-ancestors-control")) {
      event.stopPropagation();
      showNextGeneration(event.detail === 0);
      return;
    }
    const cell = personCell(event.target);
    if (!cell) return;
    event.stopPropagation();
    const { person, isRoot } = personCells.get(cell);
    if (isRoot) showAtCell(cell);
    else selectRoot(person.id);
  });
  chart.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.target instanceof Element && event.target.closest(".more-ancestors-control")) {
      event.preventDefault();
      event.stopPropagation();
      showNextGeneration(true);
      return;
    }
    const cell = personCell(event.target);
    if (!cell) return;
    event.preventDefault();
    const { person, isRoot } = personCells.get(cell);
    if (isRoot) {
      if (activeCell === cell) hidePersonCard(); else showAtCell(cell);
    } else selectRoot(person.id, true, true);
  });
  document.addEventListener("click", hidePersonCard);
  elements["person-card"].addEventListener("click", event => event.stopPropagation());
  elements["person-card"].addEventListener("pointerenter", () => clearTimeout(cardHideTimer));
  elements["person-card"].addEventListener("pointerleave", () => {
    if (document.activeElement !== activeCell && document.activeElement !== elements["person-card"]) scheduleHidePersonCard();
  });
  elements["person-card"].addEventListener("focusout", event => {
    if (event.relatedTarget !== activeCell && !elements["person-card"].contains(event.relatedTarget)) hidePersonCard();
  });
  document.addEventListener("keydown", event => { if (event.key === "Escape") hidePersonCard(); });
  window.addEventListener("scroll", event => { if (event.target !== elements["person-card"]) hidePersonCard(); }, true);
  window.addEventListener("resize", () => { updateLabelVisibility(); hidePersonCard(); });
  elements.decrease.addEventListener("click", () => { if (generations > 2) { generations--; renderChart(); } });
  elements.increase.addEventListener("click", () => showNextGeneration());
  elements["zoom-in"].addEventListener("click", () => setZoom(zoom < 400 ? Math.min(400, zoom + 25) : zoom * 2));
  elements["zoom-out"].addEventListener("click", () => setZoom(zoom > 400 ? Math.max(400, zoom / 2) : zoom - 25));
  elements["zoom-reset"].addEventListener("click", () => setZoom(100));
  const viewport = elements["chart-container"];
  let gestureZoom = null;
  let touchZoom = null;
  let pan = null;
  let suppressClick = false;
  viewport.addEventListener("pointerdown", event => {
    suppressClick = false;
    if (event.pointerType === "touch" || event.button !== 0 || zoom <= 100 || !elements["fan-chart"].contains(event.target)) return;
    pan = { id: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, dragging: false };
  });
  viewport.addEventListener("pointermove", event => {
    if (!pan || event.pointerId !== pan.id) return;
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!pan.dragging && Math.hypot(dx, dy) >= 4) {
      pan.dragging = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add("is-panning");
      hidePersonCard();
    }
    if (pan.dragging) {
      event.preventDefault();
      viewport.scrollLeft = pan.left - dx;
      viewport.scrollTop = pan.top - dy;
    }
  });
  viewport.addEventListener("pointerup", event => {
    if (!pan || event.pointerId !== pan.id) return;
    suppressClick = pan.dragging;
    pan = null;
    viewport.classList.remove("is-panning");
  });
  viewport.addEventListener("pointercancel", () => {
    pan = null;
    suppressClick = false;
    viewport.classList.remove("is-panning");
  });
  viewport.addEventListener("lostpointercapture", () => {
    pan = null;
    viewport.classList.remove("is-panning");
  });
  viewport.addEventListener("click", event => {
    if (suppressClick && event.detail !== 0) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }
  }, true);
  function gestureAnchor(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    return [clientX - rect.left, clientY - rect.top];
  }
  viewport.addEventListener("wheel", event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    if (gestureZoom !== null) return;
    const [x, y] = gestureAnchor(event.clientX, event.clientY);
    setZoom(zoom * Math.exp(-event.deltaY * 0.01), x, y);
  }, { passive: false });
  viewport.addEventListener("gesturestart", event => {
    event.preventDefault();
    gestureZoom = zoom;
  }, { passive: false });
  viewport.addEventListener("gesturechange", event => {
    event.preventDefault();
    if (gestureZoom === null) return;
    const [x, y] = gestureAnchor(event.clientX, event.clientY);
    setZoom(gestureZoom * event.scale, x, y);
  }, { passive: false });
  viewport.addEventListener("gestureend", event => {
    event.preventDefault();
    gestureZoom = null;
  }, { passive: false });
  function touchDistance(touches) {
    return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  }
  viewport.addEventListener("touchstart", event => {
    if (event.touches.length === 2) {
      touchZoom = { distance: touchDistance(event.touches), zoom };
    }
  }, { passive: true });
  viewport.addEventListener("touchmove", event => {
    if (!touchZoom || event.touches.length !== 2 || !touchZoom.distance) return;
    event.preventDefault();
    const x = (event.touches[0].clientX + event.touches[1].clientX) / 2;
    const y = (event.touches[0].clientY + event.touches[1].clientY) / 2;
    const anchor = gestureAnchor(x, y);
    setZoom(touchZoom.zoom * touchDistance(event.touches) / touchZoom.distance, ...anchor);
  }, { passive: false });
  viewport.addEventListener("touchend", event => { if (event.touches.length < 2) touchZoom = null; });
  viewport.addEventListener("touchcancel", () => { touchZoom = null; });
  elements["export-button"].addEventListener("click", () => {
    const clone = elements["fan-chart"].cloneNode(true);
    clone.setAttribute("xmlns", svgNS);
    clone.setAttribute("role", "img");
    clone.removeAttribute("style");
    clone.setAttribute("width", "1000");
    clone.setAttribute("height", "620");
    clone.querySelectorAll(".ring-labels").forEach(layer => layer.removeAttribute("display"));
    clone.querySelectorAll(".person-highlight").forEach(outline => outline.remove());
    clone.querySelectorAll(".more-ancestors-control").forEach(control => {
      control.removeAttribute("tabindex");
      control.removeAttribute("role");
      control.removeAttribute("aria-label");
      for (const path of control.children) {
        path.removeAttribute("stroke");
        path.removeAttribute("stroke-width");
        path.removeAttribute("vector-effect");
        path.removeAttribute("clip-path");
        path.setAttribute("pointer-events", "none");
      }
    });
    clone.querySelectorAll(".person-cell").forEach(cell => {
      cell.removeAttribute("tabindex");
      cell.removeAttribute("role");
      cell.removeAttribute("aria-describedby");
    });
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${displayName(tree.people.get(rootHistory.current)).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "family"}-fan-chart.svg`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  populateRoots();
  renderChart();
}
