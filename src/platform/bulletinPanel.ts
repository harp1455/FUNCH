import { koreaDate, type Post } from '../core/bulletins';
import type { Theme } from '../ui/theme';
import type { BulletinFeed } from './bulletinFeed';
import './bulletinPanel.css';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, label = '', cls = '') {
  const el = document.createElement(tag);
  el.textContent = label;
  el.className = cls;
  return el;
}

function action(label: string, click: () => void, cls = '') {
  const b = element('button', label, cls);
  b.onclick = click;
  return b;
}

/** A native scrolling reader for long operator messages. Plain text only, including titles. */
export class BulletinPanel {
  private dialog = element('dialog');
  private main = element('div', '', 'news-main');
  private status = element('div', '', 'news-state');
  private filter: 'all' | Post['kind'] = 'all';
  private current?: Post;
  private auto: boolean;
  private signature = '';
  private offset = 0;

  constructor(private feed: BulletinFeed, theme: Theme, private closed: () => void,
    private changed: () => void, private refresh: () => Promise<void>, post?: Post) {
    this.auto = !!post;
    this.current = post;
    const d = this.dialog;
    d.id = 'bulletins';
    d.setAttribute('aria-label', '공지 게시판');
    for (const [key, value] of Object.entries(theme.colors)) d.style.setProperty('--' + key, value);
    d.style.fontFamily = theme.fonts.body;
    const header = element('header');
    const update = action('새로고침', async () => {
      update.disabled = true;
      this.status.textContent = '불러오는 중…';
      await this.refresh();
      update.disabled = false;
    });
    header.append(element('h2', '공지 게시판'), this.status, update, action('닫기', () => this.closed(), 'news-close'));
    this.status.setAttribute('role', 'status');
    d.append(header, this.main);
    d.oncancel = e => { e.preventDefault(); this.back(); };
    // Replacing a focused row can move focus to the document. Capture Escape there too
    // so the game's back handler and the native dialog do not both act on one key.
    window.addEventListener('keydown', this.escape, true);
    document.body.append(d);
    d.showModal();
    this.render();
  }

  private escape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) this.back();
  };

  destroy(): void {
    window.removeEventListener('keydown', this.escape, true);
    this.dialog.close();
    this.dialog.remove();
  }

  back(): void {
    if (!this.current || this.auto) this.closed();
    else this.list();
  }

  private list(): void {
    this.auto = false;
    this.current = undefined;
    this.render();
    this.main.scrollTop = this.offset;
  }

  /** Do not reset scroll on a poll with no changes. An expired detail is closed. */
  render(): void {
    const posts = this.feed.visible();
    const offline = this.feed.status === 'offline';
    this.status.textContent = offline ? '연결 안 됨' : this.feed.status === 'idle' ? '불러오는 중…' : '';
    if (this.current && !posts.some(p => p.revision === this.current!.revision)) {
      this.current = undefined;
      this.auto = false;
    }
    const signature = [this.feed.status, this.filter, this.current?.revision, ...posts.map(p => p.revision)].join('|');
    if (signature === this.signature) return;
    this.signature = signature;
    const main = this.main;
    main.replaceChildren();
    main.scrollTop = 0;
    if (this.current) {
      const p = this.current;
      this.feed.mark(p);
      this.changed();
      const top = element('div', '', 'news-nav');
      top.append(action('‹ 목록', () => this.list()), this.badge(p), element('time', koreaDate(p.start) + ' KST'));
      const article = element('article');
      article.append(element('h3', p.title), element('p', p.body));
      main.append(top, article);
      return;
    }
    const nav = element('div', '', 'news-nav');
    for (const [value, label] of [['all','전체'], ['notice','공지사항'], ['event','이벤트 안내']] as const) {
      const tab = action(label, () => { this.filter = value; this.offset = 0; this.render(); });
      tab.setAttribute('aria-pressed', String(this.filter === value));
      nav.append(tab);
    }
    main.append(nav);
    const rows = posts.filter(p => this.filter === 'all' || p.kind === this.filter);
    if (offline) main.append(element('p', posts.length ? '마지막으로 받은 글입니다.' : '공지 목록을 받지 못했습니다. 연결을 확인하고 새로고침해 주세요.', 'news-empty'));
    if (!rows.length && !offline && this.feed.status !== 'idle') main.append(element('p', '현재 게시된 글이 없습니다.', 'news-empty'));
    for (const p of rows) {
      const row = action('', () => { this.offset = main.scrollTop; this.current = p; this.render(); }, 'news-row');
      const title = element('strong', p.title);
      if (this.feed.unread(p)) title.prepend(element('small', 'NEW'));
      row.append(this.badge(p), title, element('time', koreaDate(p.start).slice(0, 10)));
      main.append(row);
    }
  }

  private badge(p: Post) {
    const label = p.kind === 'event' ? '이벤트' : '공지';
    return element('span', p.pinned ? '고정 · ' + label : label, 'news-kind ' + p.kind);
  }
}
