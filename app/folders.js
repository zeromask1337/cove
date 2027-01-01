(function () {
'use strict';
const {pageSize} = window.CoveDLNA;

function folder(objectId, title, group='folders') {
  return {objectId,title,group,page:null,previous:[],index:0,picked:null};
}

// One server page per open folder. Back restores an exact listing (including
// the filter, page and object) without depending on the router still being up.
window.CoveFolders = class CoveFolders {
  constructor(source,controls,changed) {
    this.source = source;
    this.controls = controls;
    this.changed = changed;
    this.trail = [];
    this.current = folder(source.rootId,'');
    this.favorites = new Map();
    this.watched = new Map();
    this.pending = null;
  }

  get inFavorites() { return this.current.group==='stars'; }
  get path() {
    if (this.inFavorites) return ['Favorites'];
    return [this.source.server?.name || 'Keenetic',
      ...[...this.trail,this.current].map(f=>f.title).filter(Boolean)];
  }
  get items() {
    const {page,group} = this.current;
    if (!page) return [];
    if (group==='folders' || this.inFavorites) return page.items;
    return page.items.filter(t=>t.type==='folder' || t.type+'s'===group);
  }

  select(index) {
    const f = this.current;
    f.index = index;
    f.picked = this.items[index]?.id;
  }

  restore() {
    const f = this.current;
    const items = this.items;
    const found = items.findIndex(t=>t.id===f.picked);
    this.select(this.controls.restore_index(found,f.index,items.length));
    this.changed();
  }

  enter(item) {
    this.trail.push(this.current);
    this.current = folder(item.objectId,item.title,this.current.group);
    return this.load();
  }

  home() {
    this.trail = [];
    this.current = folder(this.source.rootId,'');
    return this.load();
  }

  filter(group) {
    if (group==='stars') {
      if (!this.inFavorites) {
        this.trail.push(this.current);
        this.current = folder(null,'Favorites','stars');
      }
      return this.showFavorites(0);
    }
    if (this.inFavorites) this.current = this.trail.pop();
    this.current.group = group;
    this.restore();
  }

  favorite(item) {
    if (this.favorites.has(item.id)) this.favorites.delete(item.id);
    else this.favorites.set(item.id,item);
    if (this.inFavorites) this.showFavorites(this.current.page.start);
  }

  showFavorites(start) {
    const list = [...this.favorites.values()];
    if (start && start>=list.length) start -= pageSize;
    const items = list.slice(start,start+pageSize);
    this.current.page = {start,items,returned:items.length,total:list.length,
      next:start+pageSize<list.length?start+pageSize:null};
    this.restore();
  }

  remember(item) {
    if (item.type==='video') this.watched.set(item.id,item);
  }

  turn(forward) {
    const {page,previous} = this.current;
    if (this.inFavorites) return this.showFavorites(forward?page.next:page.start-pageSize);
    // A server can cap RequestedCount. Keep actual offsets for Previous.
    const offsets = previous.slice();
    if (forward) offsets.push(page.start);
    return this.load(forward?page.next:offsets.pop(),offsets);
  }

  cancel() {
    this.pending?.controller.abort();
    this.pending = null;
  }

  back() {
    const restorePage = this.pending && this.current.page;
    this.cancel();
    if (!restorePage) {
      if (!this.trail.length) return false;
      this.current = this.trail.pop();
    }
    this.restore();
    return true;
  }

  retry() {
    return this.load(this.pending.start,this.pending.previous);
  }

  async load(start=0,previous=[]) {
    this.cancel();
    const controller = new AbortController();
    const request = this.pending = {start,previous,controller};
    this.changed();
    const timer = setTimeout(()=>controller.abort(),12500);
    const f = this.current;
    try {
      const page = await this.source.list(f.objectId,start,controller.signal);
      if (request!==this.pending) return;
      for (const item of page.items) {
        const old = this.watched.get(item.id) || this.favorites.get(item.id);
        if (!old) continue;
        // A reindexed object can reuse an ID for a different stream.
        if (old.src===item.src) {
          item.at = old.at;
          item.seconds = old.seconds || item.seconds;
        }
        if (this.watched.has(item.id)) this.watched.set(item.id,item);
        if (this.favorites.has(item.id)) this.favorites.set(item.id,item);
      }
      f.page = page;
      f.previous = previous;
      f.index = 0;
      f.picked = null;
      if (!this.trail.length && !start) {
        const folders = page.items.find(t=>t.type==='folder' && /^browse folders$/i.test(t.title));
        if (folders) f.picked = folders.id;
      }
      this.pending = null;
    } catch (error) {
      if (request!==this.pending) return;
      request.error = controller.signal.aborted ? 'The media server took too long to respond.' :
        error instanceof TypeError ? (this.source.mode==='helper'
          ? 'Cannot reach the Cove helper. Check that it is still running.'
          : 'Cannot reach the server. Check its address or use the Cove helper if the browser blocks access.') :
        error.message;
    } finally { clearTimeout(timer); }
    this.restore();
  }
};
})();
