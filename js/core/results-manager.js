import { esc } from '../utils/helpers.js';

let chartPromise;

export function loadChartJs(root) {
  if (window.Chart) return Promise.resolve(window.Chart);
  chartPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${root}assets/vendor/chart.umd.js`;
    s.onload = () => resolve(window.Chart);
    s.onerror = () => reject(new Error('Chart.js failed to load'));
    document.head.append(s);
  });
  return chartPromise;
}

function downsample(points, max = 150) {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

/** r: { rows:[{label,value,note?}], diagnosis:[string], charts:[{title,xLabel,yLabel,color,data:[{x,y}]}] } */
export async function renderResults(host, root, r) {
  host._charts?.forEach((c) => c.destroy());
  host._charts = [];
  host.innerHTML = `
    <div class="table-wrap"><table class="table"><tbody>
      ${r.rows.map((x) => `<tr><th scope="row">${esc(x.label)}</th><td class="num">${esc(x.value)}</td><td>${esc(x.note ?? '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div data-diagnosis></div>
    <div class="charts"></div>`;
  host.querySelector('[data-diagnosis]').innerHTML = r.diagnosis.length
    ? `<h4>What happened and why</h4><ul>${r.diagnosis.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '';
  const holder = host.querySelector('.charts');
  try {
    const Chart = await loadChartJs(root);
    const text = getComputedStyle(document.body).color;
    for (const c of r.charts) {
      const wrap = document.createElement('div');
      wrap.className = 'chart-box';
      wrap.innerHTML = `<canvas role="img" aria-label="${esc(c.title)}"></canvas>`;
      holder.append(wrap);
      host._charts.push(new Chart(wrap.firstElementChild, {
        type: 'line',
        data: { datasets: [{ label: c.title, data: downsample(c.data), borderColor: c.color, backgroundColor: c.color, pointRadius: 0, borderWidth: 2, tension: 0.2 }] },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
          scales: {
            x: { type: 'linear', title: { display: true, text: c.xLabel, color: text }, ticks: { color: text }, grid: { color: 'rgba(128,128,128,.2)' } },
            y: { beginAtZero: true, title: { display: true, text: c.yLabel, color: text }, ticks: { color: text }, grid: { color: 'rgba(128,128,128,.2)' } },
          },
          plugins: { legend: { display: false }, title: { display: true, text: c.title, color: text } },
        },
      }));
    }
  } catch {
    holder.innerHTML = '<p class="hint">Charts could not load. The table above holds the same results.</p>';
  }
}
