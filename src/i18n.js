// Every text of the interface, [English, Spanish] side by side. `TEXTS` has the shape that the common base expects.
const s = (n) => (n === 1 ? '' : 's');
const ALL = {
  // toolbar
  add: ['Add images', 'Añadir imágenes'], addTip: ['Add images (Ctrl+O)', 'Añadir imágenes (Ctrl+O)'], export: ['Export', 'Exportar'], exportTip: ['Export all (Ctrl+E)', 'Exportar todas (Ctrl+E)'],
  undo: ['Undo (Ctrl+Z)', 'Deshacer (Ctrl+Z)'], redo: ['Redo (Ctrl+Y)', 'Rehacer (Ctrl+Y)'], original: ['Original', 'Original'], originalTip: ['Hold to see the original (or hold Space)', 'Mantén pulsado para ver el original (o mantén Espacio)'],
  fit: ['Fit (F)', 'Ajustar a la vista (F)'], actual: ['Actual pixels (1)', 'Tamaño real (1)'], background: ['Preview background', 'Fondo de la vista'], checker: ['Checker', 'Cuadros'], dark: ['Dark', 'Oscuro'], light: ['Light', 'Claro'],
  load: ['Load palette', 'Abrir paleta'], loadTip: ['Load a saved palette and apply it', 'Abrir una paleta guardada y aplicarla'], save: ['Save palette', 'Guardar paleta'], saveTip: ['Save the current color changes', 'Guardar los cambios de color actuales'],

  // images and view
  images: ['Images', 'Imágenes'], batchHint: ['Every image in the list shares the same color groups, so one change applies to the whole batch.', 'Todas las imágenes de la lista comparten los grupos de color: un cambio se aplica a todas.'], remove: ['Remove from list', 'Quitar de la lista'],
  dropHere: ['Drop images here', 'Suelta aquí las imágenes'], browse: ['or browse your files', 'o búscalas en tu PC'], formats: ['PNG, JPG, BMP, TGA, GIF · drop several to edit them as a batch', 'PNG, JPG, BMP, TGA, GIF · suelta varias para editarlas a la vez'], dropAdd: ['Drop to add images', 'Suelta para añadir las imágenes'],
  analyzing: ['Analyzing…', 'Analizando…'], working: ['Working on the textures…', 'Trabajando en las texturas…'], preview: ['preview', 'vista previa'],
  noImages: ['No images loaded', 'Sin imágenes'], imageCount: [(n) => `${n} image${s(n)}`, (n) => (n === 1 ? '1 imagen' : `${n} imágenes`)], groupCount: [(n) => `${n} group${s(n)}`, (n) => `${n} grupo${s(n)}`], changedCount: [(n) => `${n} changed`, (n) => `${n} cambiado${s(n)}`],
  'stats.colors': [(n) => `${n.toLocaleString('en')} unique color${s(n)}`, (n) => `${n.toLocaleString('es')} color${n === 1 ? '' : 'es'} distinto${s(n)}`], 'stats.texture': ['texture mode', 'modo textura'],

  // groups
  groups: ['Color groups', 'Grupos de color'], mode: ['Mode', 'Modo'], 'mode.ui': ['UI / Flat', 'UI / Plano'], 'mode.ui.tip': ['Flat UI: few colors, anti-aliased edges, soft button gradients', 'UI plana: pocos colores, bordes suavizados, degradados suaves'],
  'mode.illustration': ['Illustration', 'Ilustración'], 'mode.illustration.tip': ['Shaded art: hue-shifted shadows and highlights', 'Dibujo con sombras: sombras y brillos que cambian de tono'],
  'mode.texture': ['Texture', 'Textura'], 'mode.texture.tip': ['Realistic or noisy textures (denim, skin, blood…): groups by material area, not by single colors', 'Texturas realistas o con ruido (tela, piel, sangre…): agrupa por material, no por colores sueltos'],
  grouping: ['Grouping', 'Agrupar'], split: ['Split', 'Separar'], join: ['Merge', 'Juntar'], hue: ['Hue shifts', 'Matices'], 'hue.tip': ['How much of the original hue variation (e.g. warm shadows on yellow) is kept in the new color', 'Cuánta variación de tono del original (por ejemplo, sombras cálidas en un amarillo) se mantiene en el color nuevo'], flatten: ['Flatten', 'Quitar'], keep: ['Keep', 'Mantener'],
  pick: ['Pick', 'Elegir'], pickTip: ['Click the image to find its group (I)', 'Haz clic en la imagen para encontrar su grupo (I)'], newGroup: ['New group', 'Grupo nuevo'], newGroupTip: ['Click a material the groups missed to make it its own group (N)', 'Haz clic en un material sin grupo para darle uno propio (N)'],
  'hint.pick': ['Click the image to find its group.', 'Haz clic en la imagen para encontrar su grupo.'], 'hint.newgroup': ['Click a material the groups missed: it becomes its own group.', 'Haz clic en un material sin grupo y tendrá uno propio.'],
  merge: ['Merge selected', 'Juntar marcados'], mergeTip: ['Merge the checked groups into one', 'Juntar en uno los grupos marcados'], resetAll: ['Reset colors', 'Quitar cambios'], resetAllTip: ['Undo all color changes', 'Volver a todos los colores originales'],
  selectTip: ['Select to merge', 'Marcar para juntar'], changeTip: ['Change this color', 'Cambiar este color'], reset: ['Reset', 'Original'], resetTip: ['Back to the original color', 'Volver al color original'],
  nothingThere: ['Nothing to group there (transparent area).', 'Ahí no hay nada que agrupar (zona transparente).'], noGroupThere: ['No group there (transparent area).', 'Ahí no hay ningún grupo (zona transparente).'],
  groupColor: ['Group color', 'Color del grupo'], new: ['New', 'Nuevo'], pickerHint: ['Shading, highlights and gradients follow the new color.', 'Las sombras, los brillos y los degradados siguen al color nuevo.'],

  // export and palettes
  exportTitle: ['Export images', 'Exportar imágenes'], folder: ['Output folder', 'Carpeta de destino'], sameFolder: ['Same folder as each source image', 'La misma carpeta de cada imagen'], browserFolder: ['Your browser downloads folder', 'La carpeta de descargas del navegador'], choose: ['Choose…', 'Elegir…'],
  suffix: ['File name suffix', 'Final del nombre'], example: [(f) => `e.g. ${f}`, (f) => `por ejemplo, ${f}`], skip: ["Don't overwrite existing files (adds a number)", 'No sobrescribir archivos (añade un número)'], cancel: ['Cancel', 'Cancelar'],
  needSuffix: ['Add a suffix or choose another folder, so the originals are not overwritten.', 'Pon un final al nombre o elige otra carpeta, para no sobrescribir los originales.'], noFolder: ['no folder', 'sin carpeta'],
  rendering: [(k, n) => `Rendering ${k} of ${n} at full resolution…`, (k, n) => `Creando ${k} de ${n} a resolución completa…`], sourceFolder: ['the source folder', 'la carpeta de origen'],
  exported: [(n, dir) => `Exported ${n} image${s(n)}${dir ? ` to ${dir}` : ''}.`, (n, dir) => `${n === 1 ? '1 imagen exportada' : `${n} imágenes exportadas`}${dir ? ` en ${dir}` : ''}.`], exportedSome: [(ok, bad, e) => `Exported ${ok}, failed ${bad}: ${e}`, (ok, bad, e) => `Exportadas: ${ok}. Con error: ${bad}. ${e}`],
  palette: ['Palette', 'Paleta'], paletteSaved: ['Palette saved.', 'Paleta guardada.'], imagesFirst: ['Add images first, then load a palette to apply it.', 'Añade antes las imágenes y luego abre la paleta para aplicarla.'], paletteApplied: [(k, n) => `Palette applied: ${k} of ${n} colors matched.`, (k, n) => `Paleta aplicada: coinciden ${k} de ${n} colores.`],

  // errors
  'fail.format': ['No supported images (PNG, JPG, BMP, TGA, GIF).', 'Ninguna imagen compatible (PNG, JPG, BMP, TGA, GIF).'], 'fail.open': [(n, e) => `Couldn't open ${n} file${s(n)}: ${e}`, (n, e) => `No se ha${n === 1 ? '' : 'n'} podido abrir ${n} archivo${s(n)}: ${e}`],
  'fail.group': [(e) => `Grouping failed: ${e}`, (e) => `No se ha podido agrupar: ${e}`], 'fail.undo': [(e) => `Undo failed: ${e}`, (e) => `No se ha podido deshacer: ${e}`], 'fail.newGroup': [(e) => `Couldn't add a group: ${e}`, (e) => `No se ha podido añadir el grupo: ${e}`],
  'fail.merge': [(e) => `Merge failed: ${e}`, (e) => `No se han podido juntar: ${e}`], 'fail.palette': ['That file is not a HueGroups palette.', 'Ese archivo no es una paleta de HueGroups.'],
};
const pick = (i) => Object.fromEntries(Object.entries(ALL).map(([k, v]) => [k, v[i]]));
export const TEXTS = { en: pick(0), es: pick(1) };
