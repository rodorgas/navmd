interface Mermaid {
  initialize(options: object): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

let loading: Promise<Mermaid> | undefined;
let drawn = 0;

function load(): Promise<Mermaid> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/_navmd/mermaid.js';
    script.onload = () => resolve((window as unknown as { mermaid: Mermaid }).mermaid);
    script.onerror = () => reject(new Error('Could not load Mermaid'));
    document.head.append(script);
  });
  return loading;
}

/** The diagram as SVG. Fails if the text is not a valid one. */
export async function drawMermaid(text: string, dark: boolean): Promise<string> {
  const mermaid = await load();
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: dark ? 'dark' : 'default',
  });
  const { svg } = await mermaid.render(`navmd-diagram-${++drawn}`, text);
  return svg;
}
