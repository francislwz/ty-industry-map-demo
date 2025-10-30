// app.js (改进版)：自动诊断 fetch 错误并在失败时尝试本地代理
// 默认 CSV 链接指向你的 yunpan 地址（可在页面输入框修改或留空以使用默认）
const DEFAULT_NODES = 'https://yunpan.huazhenglabs.com/tupu/chanyelian/data/nodes.csv';
const DEFAULT_EDGES = 'https://yunpan.huazhenglabs.com/tupu/chanyelian/data/edges.csv';

// 代理前缀（如果你运行上面的 server.js，则可用）
// 例如：http://localhost:3000/proxy?url=
const LOCAL_PROXY_PREFIX = 'http://localhost:3000/proxy?url=';

const svg = d3.select('#svgCanvas');
const vizContainer = document.getElementById('viz');
function getCanvasSize() {
  return {
    width: Math.max(600, vizContainer.clientWidth || 800),
    height: Math.max(400, vizContainer.clientHeight || 600)
  };
}
let { width, height } = getCanvasSize();
const container = svg.append('g');
let linkGroup = container.append('g').attr('class', 'links');
let nodeGroup = container.append('g').attr('class', 'nodes');
const zoom = d3.zoom().on('zoom', (event) => { container.attr('transform', event.transform); });
svg.call(zoom);

// color
const colorScale = d3.scaleOrdinal()
  .domain(['龙头企业','核心企业','原材料供应','国内供应','海外研发','默认'])
  .range(['#d43b3b','#ff8c00','#1f78b4','#6a3d9a','#6b8e23','#999']);

let simulation = d3.forceSimulation()
  .force('link', d3.forceLink().id(d => d.id).distance(120).strength(0.6))
  .force('charge', d3.forceManyBody().strength(-350))
  .force('center', d3.forceCenter(width / 2, height / 2));

const nodesUrlInput = document.getElementById('nodesUrl');
const edgesUrlInput = document.getElementById('edgesUrl');
document.getElementById('loadUrls').addEventListener('click', () => {
  const nurl = nodesUrlInput.value.trim();
  const eurl = edgesUrlInput.value.trim();
  if (!nurl || !eurl) { alert('请填写 nodes.csv 与 edges.csv 的公开 URL（例如 yunpan 的链接）。'); return; }
  loadData(nurl, eurl);
});
document.getElementById('resetBtn').addEventListener('click', () => resetView());
document.getElementById('searchBox').addEventListener('input', (e) => filterBySearch(e.target.value.trim().toLowerCase()));
document.getElementById('typeFilter').addEventListener('change', (e) => filterByType(e.target.value));
window.addEventListener('resize', () => {
  const s = getCanvasSize(); width = s.width; height = s.height;
  simulation.force('center', d3.forceCenter(width / 2, height / 2));
});

function showDetails(d) {
  const container = document.getElementById('details');
  container.innerText = `ID: ${d.id || '-'}
名称: ${d.name || '-'}
类型: ${d.type || '-'}
位置: ${d.location || '-'}
本地关联: ${d.local_relation || '-'}
产能(2024): ${d.capacity_2024 || '-'}
技术优势: ${d.tech_advantage || '-'}
备注: ${d.notes || '-'}
来源: ${d.source || '-'}
可信度: ${d.trust_level || '-'}`;
}

function parseCapacity(capStr) {
  if (!capStr) return 1;
  const nums = (capStr.match(/\d+/g) || []).map(n => +n);
  return nums.length ? Math.max(...nums) : 1;
}

// fetch wrapper: attempt direct fetch, on failure return error object
async function tryFetchText(url) {
  try {
    const resp = await fetch(url, { method: 'GET', credentials: 'omit' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
    const text = await resp.text();
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: err };
  }
}

// loadData with fallback to local proxy if direct fetch fails
async function loadData(nodesUrl = DEFAULT_NODES, edgesUrl = DEFAULT_EDGES) {
  try {
    // Try nodes
    let resNodes = await tryFetchText(nodesUrl);
    if (!resNodes.ok) {
      console.warn('Direct fetch nodes failed:', resNodes.error);
      // Try via local proxy
      const proxyNodesUrl = LOCAL_PROXY_PREFIX + encodeURIComponent(nodesUrl);
      const resProxyNodes = await tryFetchText(proxyNodesUrl);
      if (resProxyNodes.ok) {
        resNodes = resProxyNodes;
        console.info('nodes loaded via local proxy');
      } else {
        // Final failure - show detailed message to user and console
        console.error('Nodes fetch failed direct and via local proxy:', resNodes.error, resProxyNodes.error);
        alert('加载 nodes.csv 失败：\n- 可能的原因：URL 错误 或 目标服务器未开启 CORS。\n- 控制台中有详细错误信息。\n\n建议：\n1) 在浏览器地址栏打开目标 URL 确认可访问；\n2) 使用本地代理（我已提供 server.js 示例）；\n3) 或把 CSV 上传到 GitHub raw（raw.githubusercontent.com 支持 CORS）。');
        throw new Error('nodes fetch failed');
      }
    }

    // Try edges
    let resEdges = await tryFetchText(edgesUrl);
    if (!resEdges.ok) {
      console.warn('Direct fetch edges failed:', resEdges.error);
      const proxyEdgesUrl = LOCAL_PROXY_PREFIX + encodeURIComponent(edgesUrl);
      const resProxyEdges = await tryFetchText(proxyEdgesUrl);
      if (resProxyEdges.ok) {
        resEdges = resProxyEdges;
        console.info('edges loaded via local proxy');
      } else {
        console.error('Edges fetch failed direct and via local proxy:', resEdges.error, resProxyEdges.error);
        alert('加载 edges.csv 失败（同上错误原因与建议）。');
        throw new Error('edges fetch failed');
      }
    }

    const nodes = d3.csvParse(resNodes.text);
    const edges = d3.csvParse(resEdges.text);
    nodes.forEach(n => {
      n.id = (n.id && String(n.id).trim()) || (n.name && String(n.name).trim());
      n.capacity_num = parseCapacity(n.capacity_2024);
      n.type = n.type && n.type.trim();
    });

    renderGraph(nodes, edges);
  } catch (err) {
    console.error('loadData error:', err);
  }
}

function renderGraph(nodes, links) {
  nodeGroup.selectAll('*').remove();
  linkGroup.selectAll('*').remove();
  simulation.stop();

  const nodeById = new Map(nodes.map(d => [d.id, d]));
  const nodeByName = new Map(nodes.map(d => [d.name, d]));

  links.forEach(l => {
    if (nodeById.has(l.source)) l.source = nodeById.get(l.source);
    else if (nodeByName.has(l.source)) l.source = nodeByName.get(l.source);
    if (nodeById.has(l.target)) l.target = nodeById.get(l.target);
    else if (nodeByName.has(l.target)) l.target = nodeByName.get(l.target);
  });

  const resolvedLinks = links.filter(l => l.source && l.target);

  const link = linkGroup.selectAll('line')
    .data(resolvedLinks)
    .enter()
    .append('line')
    .attr('class', 'link')
    .attr('stroke-width', 1.2)
    .attr('stroke', '#999')
    .attr('stroke-opacity', 0.6);

  const node = nodeGroup.selectAll('g')
    .data(nodes, d => d.id)
    .enter()
    .append('g')
    .attr('class', 'node')
    .call(drag(simulation));

  node.append('circle')
    .attr('r', d => Math.max(6, Math.min(36, Math.sqrt(d.capacity_num || 1) * 2)))
    .attr('fill', d => colorScale(d.type || '默认'))
    .attr('stroke', '#fff')
    .attr('stroke-width', 1.2)
    .on('click', (event, d) => showDetails(d));

  node.append('text')
    .attr('dy', 3)
    .attr('x', 10)
    .style('font-size', 11)
    .text(d => d.name ? (d.name.length > 28 ? d.name.slice(0, 26) + '…' : d.name) : d.id);

  simulation.nodes(nodes).on('tick', ticked);
  simulation.force('link').links(resolvedLinks);
  simulation.alpha(1).restart();

  function ticked() {
    link
      .attr('x1', d => clampX(d.source.x))
      .attr('y1', d => clampY(d.source.y))
      .attr('x2', d => clampX(d.target.x))
      .attr('y2', d => clampY(d.target.y));
    node.attr('transform', d => `translate(${clampX(d.x)},${clampY(d.y)})`);
  }
  function clampX(x) { return Math.max(20, Math.min(width - 20, x)); }
  function clampY(y) { return Math.max(20, Math.min(height - 20, y)); }
  resetView();
}

function resetView() { svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(0,0).scale(1)); }
function filterBySearch(q) {
  if (!q) { nodeGroup.selectAll('g').style('opacity', 1); return; }
  nodeGroup.selectAll('g').style('opacity', d => {
    const found = (d.name && d.name.toLowerCase().includes(q)) || (d.id && d.id.toLowerCase().includes(q));
    return found ? 1 : 0.12;
  });
}
function filterByType(type) {
  if (type === 'all') { nodeGroup.selectAll('g').style('opacity', 1); return; }
  nodeGroup.selectAll('g').style('opacity', d => (d.type === type || d.local_relation === type) ? 1 : 0.12);
}
function drag(sim) {
  function dragstarted(event, d) { if (!event.active) sim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; }
  function dragged(event, d) { d.fx = event.x; d.fy = event.y; }
  function dragended(event, d) { if (!event.active) sim.alphaTarget(0); d.fx = d.x; d.fy = d.y; }
  return d3.drag().on('start', dragstarted).on('drag', dragged).on('end', dragended);
}

// initial load
nodesUrlInput.value = DEFAULT_NODES;
edgesUrlInput.value = DEFAULT_EDGES;
loadData();