import { SaveBar } from "@shopify/app-bridge-react";

export function SettingsBar({id, dirty, busy, save, discard, zh}: {
  id:string; dirty:boolean; busy:boolean; save:()=>void; discard:()=>void; zh:boolean;
}) {
  return <SaveBar id={id} open={dirty}>
    <button type="button" {...{variant:"primary"}} disabled={busy} onClick={save}>{zh ? "保存" : "Save"}</button>
    <button type="button" disabled={busy} onClick={discard}>{zh ? "放弃更改" : "Discard"}</button>
  </SaveBar>;
}
