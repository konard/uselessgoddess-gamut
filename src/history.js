const copy = (value) => structuredClone(value);

export class ProjectHistory {
  #entries;
  #index;
  #limit;

  constructor(initialState, limit = 80) {
    this.#entries = [copy(initialState)];
    this.#index = 0;
    this.#limit = limit;
  }

  get canUndo() {
    return this.#index > 0;
  }

  get canRedo() {
    return this.#index < this.#entries.length - 1;
  }

  get current() {
    return copy(this.#entries[this.#index]);
  }

  commit(state) {
    this.#entries = this.#entries.slice(0, this.#index + 1);
    this.#entries.push(copy(state));
    if (this.#entries.length > this.#limit) this.#entries.shift();
    this.#index = this.#entries.length - 1;
    return this.current;
  }

  undo() {
    if (this.canUndo) this.#index -= 1;
    return this.current;
  }

  redo() {
    if (this.canRedo) this.#index += 1;
    return this.current;
  }

  reset(state) {
    this.#entries = [copy(state)];
    this.#index = 0;
    return this.current;
  }
}
