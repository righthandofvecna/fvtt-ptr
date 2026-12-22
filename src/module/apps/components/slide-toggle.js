export default class SlideToggleElement extends foundry.applications.elements.AbstractFormInputElement {
  static tagName = "slide-toggle";

  #defaultValue;
  _controller;

  constructor(...args) {
    super(...args);
    this._internals.role = "switch";
    this._value = this.getAttribute("value");
    this.#defaultValue = this._value;
  }

  get defaultValue() {
    return this.#defaultValue;
  }

  get checked() {
    return this.hasAttribute("checked");
  }

  set checked(checked) {
    this.toggleAttribute("checked", checked);
    this._refresh();
  }

  get value() {
    return super.value;
  }

  set value(value) {
    this._setValue(value);
  }

  _getValue() {
    if (typeof this._value === "string") return this._value;
    return this.checked;
  }

  connectedCallback() {
    this.replaceChildren(...this._buildElements());
    this._refresh();
    this._activateListeners();
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
  }

  disconnectedCallback() {
    this._controller?.abort();
  }

  _buildElements() {
    const track = document.createElement("div");
    track.classList.add("slide-toggle-track");
    const thumb = document.createElement("div");
    thumb.classList.add("slide-toggle-thumb");
    track.append(thumb);
    return [track];
  }

  _activateListeners() {
    const { signal } = this._controller = new AbortController();
    this.addEventListener("click", this._onClick.bind(this), { signal });
    this.addEventListener("keydown", event => event.key === " " ? this._onClick(event) : null, { signal });
  }

  _refresh() {
    super._refresh();
    this._internals.ariaChecked = `${this.hasAttribute("checked")}`;
  }

  _onClick(event) {
    event.preventDefault();
    this.checked = !this.checked;
    this.dispatchEvent(new Event("input", { bubbles: true, cancelable: true }));
    this.dispatchEvent(new Event("change", { bubbles: true, cancelable: true }));
  }
}
