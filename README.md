# Fam Fan
<img width="869" height="511" alt="image" src="https://github.com/user-attachments/assets/9f5c6237-7f36-4bc0-b3b5-2b0e9c492b6f" />

Create an ancestry fan chart from a GEDCOM file, entirely offline. Open `index.html` to get started; the initial tree is sample data.

- Search or browse for a root person and choose up to 15 generations. Select the three dots to show another generation when more ancestors are known.
- Use the icon on the settings pane to collapse or expand it.
- Hover for details; select a person to change the root. Use the arrows to navigate selection history.
- Pinch or use the controls to zoom, then drag or scroll to pan. Names in dense rings appear as you zoom in. Export the full chart as SVG.

Files must use UTF-8 or UTF-16. The first linked parent family is used; loading a new file clears selection history.

Run the parser tests with `node --test app.test.js`.
