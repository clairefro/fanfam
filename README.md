# Fam Fan
<img width="869" height="511" alt="image" src="https://github.com/user-attachments/assets/9f5c6237-7f36-4bc0-b3b5-2b0e9c492b6f" />

A static, private GEDCOM ancestry fan chart. Open `index.html` in a browser, choose or drop a `.ged` or `.gedcom` file, select a starting person and export the chart as SVG. The initial tree is sample data.

The site uses system fonts and works offline without external services.

The chart shows two to eight generations, including the starting person. Missing ancestors appear as empty places. If a person has multiple parent families, the first linked family is used. GEDCOM files must be UTF-8 or UTF-16 encoded. Files are read locally and are not uploaded.

Hover over or focus on a person to see their relationship to the starting person and their available birth, death, sex, occupation, residence, burial, family, marriage, notes, and source details. Notes and source citations attached to individuals or their events are supported, including references to shared notes and source records. Select an ancestor to make them the starting person; tap or select the center person to see their details. Press Escape to dismiss the card.

Use the chart's zoom controls or pinch on a trackpad or touchscreen to enlarge it, then drag, scroll, or swipe within the chart to pan. Select the percentage to reset the zoom. SVG export always includes the full chart, regardless of zoom.

Run the parser tests with `node --test app.test.js`.
