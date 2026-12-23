import { PTUItem } from '../base.js';

class PTUSpiritAction extends PTUItem {
  get spiritCost() {
    return Number(this.system.cost) || 0;
  }
}

export { PTUSpiritAction };
