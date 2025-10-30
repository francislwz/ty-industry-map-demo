// app.js: D3 力导向图 + CSV 加载 + 简单交互
// 依赖：D3 v7（通过 CDN 在 index.html 中加载）

const DEFAULT_NODES = 'data/nodes.csv';
const DEFAULT_EDGES = 'data/edges.csv';

const svg = d3.select('#svgCanvas');
const width = parseInt(svg.style('width'));
const height = parseInt(svg.style('height'));

const container = svg.append('g');

let linkGroup = container.append('g').attr('class', 'links');
let nodeGroup = container.append('g').attr('class', 'nodes');

const zoom = d3.zoom().on('zoom', (event) => {
  container.attr('transform', event.transform);
});
svg.call(zoom);

const colorScale = d3.scaleOrdinal()
  .domain(['上游：全球原材料与核心零部件','国内协同制造基地','太原制造核心层（太原为中枢）','下游：全球应用场景与市场网络','龙头企业','核心企业','原材料供应','国内供应','海外研发'])
  .range(['#0b66a3','#2a7a2a','#a32a2a','#a37a1a','#d43b3b','#ff8c00','#1f78b4','#6a3d9a','#6b8e23']);

let simulation = d3.forceSimulation()
  .force('link', d3.forceLink().id(d => d.id).distance(110).strength(0.6))
  .force('charge', d3.forceManyBody().strength(-300))
  .force('center', d3.forceCenter(width / 2, height / 2));

// UI elements
const nodesUrlInput = document.getElementById('nodesUrl');
const edgesUrlInput = document.getElementById('edgesUrl');
document.getElementById('loadUrls').addEventListener('click', () => {
  const nurl = nodesUrlInput.value.trim();
  const eurl = edgesUrlInput.value.trim();
  if (!nurl || !eurl) {
    alert('请填写 nodes.csv 与 edges.csv 的公开 URL（raw CSV）。');
    return;
  }
  loadData(nurl, eurl);
});
document.getElementById('resetBtn').addEventListener('click', () => {
  resetView();
});
document.getElementById('searchBox').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  filterBySearch(q);
});
document.getElementById('typeFilter').addEventListener('change', (e) => {
  filterByType(e.target.value);
});

function showDetails(d) {
  const container = document.getElementById('details');
  container.innerText = `ID: ${d.id}
名称: ${d.name}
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
  // 试着从类似 "矿用机械860台/年;起重机4200台/年" 中抽数值（取最大）
  const nums = (capStr.match(/\d+/g) || []).map(d => +d);
  return nums.length ? Math.max(...nums) : 1;
}

async function loadData(nodesUrl = DEFAULT_NODES, edgesUrl = DEFAULT_EDGES) {
  try {
    const [nodesText, edgesText] = await Promise.all([
      fetch(nodesUrl).then(r => {
        if (!r.ok) throw new Error(`获取 nodes.csv 失败: ${r.status}`);
        return r.text();
      }),
      fetch(edgesUrl).then(r => {
        if (!r.ok) throw new Error(`获取 edges.csv 失败: ${r.status}`);
        return r.text();
      })
    ]);

    const nodes = d3.csvParse(nodesText);
    const edges = d3.csvParse(edgesText);

    // Standardize fields
    nodes.forEach(n => {
      n.id = n.id || n.name;
      n.capacity_num = parseCapacity(n.capacity_2024);
    });
    edges.forEach(e => {
      // ensure source/target are IDs or names existing in nodes
      e.source = e.source;
      e.target = e.target;
    });

    renderGraph(nodes, edges);
  } catch (err) {
    alert('加载数据失败：' + err.message + '\n请检查 URL 是否允许跨域（CORS）。');
    console.error(err);
  }
}

function renderGraph(nodes, links) {
  // reset
  nodeGroup.selectAll('*').remove();
  linkGroup.selectAll('*').remove();
  simulation.stop();

  // Build index maps for source/target resolution
  const idSet = new Set(nodes.map(d => d.id));

  // If edges refer to names rather than ids, accept both
  links.forEach(l => {
    if (!idSet.has(l.source) && idSet.has(l.source)) l.source = l.source;
    if (!idSet.has(l.target) && idSet.has(l.target)) l.target = l.target;
  });

  // draw links
  const link = linkGroup.selectAll('line')
    .data(links)
    .enter()
    .append('line')
    .attr('class', 'link')
    .attr('stroke-width', d => 1.2);

  // draw nodes
  const node = nodeGroup.selectAll('g')
    .data(nodes, d => d.id)
    .enter()
    .append('g')
    .attr('class', 'node')
    .call(drag(simulation));

  node.append('circle')
    .attr('r', d => Math.max(6, Math.min(40, Math.sqrt(d.capacity_num || 1) * 2)))
    .attr('fill', d => colorScale(d.type || d['type'] || d['local_relation'] || '默认'))
    .attr('stroke', '#fff')
    .attr('stroke-width', 1.2)
    .on('click', (event, d) => {
      showDetails(d);
    });

  node.append('text')
    .attr('dy', 3)
    .attr('x', 10)
    .style('font-size', 11)
    .text(d => d.name ? (d.name.length > 26 ? d.name.slice(0, 24) + '…' : d.name) : d.id);

  simulation.nodes(nodes).on('tick', ticked);
  simulation.force('link').links(links);
  simulation.alpha(1).restart();

  function ticked() {
    link
      .attr('x1', d => clampX(d.source.x))
      .attr('y1', d => clampY(d.source.y))
      .attr('x2', d => clampX(d.target.x))
      .attr('y2', d => clampY(d.target.y));

    node
      .attr('transform', d => `translate(${clampX(d.x)},${clampY(d.y)})`);
  }

  function clampX(x) {
    return Math.max(20, Math.min(width - 20, x));
  }
  function clampY(y) {
    return Math.max(20, Math.min(height - 20, y));
  }

  // zoom to fit initial
  resetView();
}

function resetView() {
  svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(0,0).scale(1));
}

function filterBySearch(q) {
  if (!q) {
    nodeGroup.selectAll('g').style('opacity', 1);
    return;
  }
  nodeGroup.selectAll('g').style('opacity', d => {
    const found = (d.name && d.name.toLowerCase().includes(q)) || (d.id && d.id.toLowerCase().includes(q));
    return found ? 1 : 0.12;
  });
}

function filterByType(type) {
  if (type === 'all') {
    nodeGroup.selectAll('g').style('opacity', 1);
    return;
  }
  nodeGroup.selectAll('g').style('opacity', d => {
    return (d.type === type || d.local_relation === type) ? 1 : 0.12;
  });
}

function drag(sim) {
  function dragstarted(event, d) {
    if (!event.active) sim.alphaTarget(0.3).restart();
    d.fx = d.x;
    d.fy = d.y;
  }

  function dragged(event, d) {
    d.fx = event.x;
    d.fy = event.y;
  }

  function dragended(event, d) {
    if (!event.active) sim.alphaTarget(0);
    // keep nodes fixed after drag (comment out to restore free float)
    d.fx = d.x;
    d.fy = d.y;
  }

  return d3.drag()
    .on('start', dragstarted)
    .on('drag', dragged)
    .on('end', dragended);
}

// initial load
loadData();