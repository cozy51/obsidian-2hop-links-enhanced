import { ItemView } from "obsidian";
export const VIEW = "2hop-links-enhanced-view";
export class SeparatePaneView extends ItemView {
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return "2Hop Links Enhanced";
  }
  getIcon() {
    return "network";
  }
}
