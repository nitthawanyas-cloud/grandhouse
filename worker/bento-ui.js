import bentoCss from './bento-ui.css?raw';
import limeCss from './lime-ui.css?raw';
// Layout only; all forms, role checks, state and business handlers stay in their original pages.
export function bentoPage(html,kind){return html.replace('<html','<html data-gh-lime data-gh-bento="'+kind+'"').replace('</head>',()=>'<style id="gh-bento-theme">'+bentoCss+'</style><style id="gh-lime-theme">'+limeCss+'</style></head>');}
