import { render } from 'preact';
import { App } from './ui/App';
import './ui/style.css';

// Ask the browser not to evict our storage under pressure (scripts live only on this device).
void navigator.storage?.persist?.().catch(() => undefined);

render(<App />, document.getElementById('app')!);
