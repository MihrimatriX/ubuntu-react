// Registers happy-dom globals (window, document) so component tests can render React.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();
// happy-dom has no FontFaceSet; Terminal waits for its font, which never arrives here.
Object.assign(document, { fonts: { check: () => false, load: () => new Promise(() => undefined) } });
