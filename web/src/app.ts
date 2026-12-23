import { createContent } from './content';
import { createExplorer } from './explorer';
import { followChanges } from './live';
import { createOutline } from './outline';
import { readFrame, readPage, rootOf } from './page';
import { controlSidebars } from './sidebars';

const page = readPage(document);
const { bar, notice, filter, sidebars } = readFrame(document);
const root = rootOf(document)!;
const covered = () => bar.offsetHeight;

controlSidebars(sidebars);
const explorer = createExplorer({ element: page.explorer, panel: sidebars.explorer.panel, filter, root });
const outline = createOutline(page.outline, covered);
const content = createContent(page.content, covered);

addEventListener('pageshow', ({ persisted }) => {
  // Back from the browser's cache, with folders opened on other pages meanwhile.
  if (persisted) explorer.restore();
});
followChanges({ root, exists: page.exists, notice, content, explorer, outline });
