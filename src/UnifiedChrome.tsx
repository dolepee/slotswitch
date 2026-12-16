import type { ReactNode } from "react";
const footer="<footer class=\"ss-footer\"><div class=\"ss-wrap\"><a class=\"ss-brand\" href=\"/\">SlotSwitch</a><nav aria-label=\"Evidence and help\"><a href=\"/example\">Recovery example</a><a href=\"/demo\">Historical replay</a><a href=\"/clinic-4-proof/\">Audit receipts</a><a href=\"/booth-rescue-proof.html\">Booth Rescue receipts</a><a href=\"/#clinic-access\">Find a clinic</a></nav></div></footer>";
type NavigationLinks = {createHref: string; transfers?: string};
function Links({createHref, transfers}: NavigationLinks) {
  return <><a href={createHref}>Create clinic</a><a href="/practice">Clinic practice</a><a href="/booth-rescue/">Booth Rescue</a>{transfers && <a href={transfers}>Transfers</a>}</>;
}
export function UnifiedHeader({createHref, transfers, wallet}: NavigationLinks & {wallet?: ReactNode}) {
  return <header className="ss-chrome ss-single"><div className="ss-wrap">
    <a className="ss-brand" href="/" aria-label="SlotSwitch home"><span aria-hidden="true">▰</span> SlotSwitch</a>
    <nav className="ss-desktop-nav" aria-label="SlotSwitch navigation"><Links createHref={createHref} transfers={transfers}/></nav>
    <details className="ss-menu"><summary>Menu</summary><nav aria-label="SlotSwitch navigation"><Links createHref={createHref} transfers={transfers}/></nav></details>
    <div className="ss-wallet">{wallet ?? <a href="/#wallet-setup">Wallet setup</a>}</div>
  </div></header>;
}
export function UnifiedFooter(){ return <div dangerouslySetInnerHTML={{__html:footer}} /> }
