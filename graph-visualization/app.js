// ==========================================
        // STATE & DATA MODEL
        // ==========================================
        let nodes = []; // { id, label, x, y }
        let edges = []; // { id, u, v, cx, cy, isCustomCurve, weight: number|null, dashed?: boolean }
        let isDirected = false;
        let currentMode = 'interact'; // 'interact' | 'add-node' | 'add-edge' | 'weight' | 'delete'
        let repTab = 'degree'; // 'degree' | 'matrix'

        const MAX_HISTORY = 60;
        let historyStack = [];
        let redoStack = [];

        let selectedSourceNodeId = null;
        let dragState = null;
        let activeHandleEdgeId = null;
        let editingWeightEdgeId = null;
        let editingNodeId = null;
        let nextNodeNum = 1;
        let nextEdgeId = 1;

        const svg = document.getElementById('graph-svg');
        const guidesLayer = document.getElementById('guides-layer');
        const edgesLayer = document.getElementById('edges-layer');
        const crossingsLayer = document.getElementById('crossings-layer');
        const handlesLayer = document.getElementById('handles-layer');
        const weightsLayer = document.getElementById('weights-layer');
        const nodesLayer = document.getElementById('nodes-layer');

        function formatNum(val) {
            return Number.isInteger(val) ? val.toString() : val.toFixed(2).replace(/\.?0+$/, '');
        }

        // ==========================================
        // UNDO / REDO SYSTEM
        // ==========================================
        function cloneState() {
            return {
                nodes: nodes.map(n => ({ ...n })),
                edges: edges.map(e => ({ ...e })),
                isDirected,
                nextNodeNum,
                nextEdgeId
            };
        }

        function applySnapshot(snap) {
            nodes = snap.nodes.map(n => ({ ...n }));
            edges = snap.edges.map(e => ({ ...e }));
            isDirected = snap.isDirected;
            nextNodeNum = snap.nextNodeNum;
            nextEdgeId = snap.nextEdgeId;
            document.getElementById('directed-toggle').checked = isDirected;
            selectedSourceNodeId = null;
            updateSelectedIndicator();
            closeAllPopovers();
            updateHistoryButtons();
            render();
        }

        function pushHistory(clearRedo = true) {
            const snap = cloneState();
            const prev = historyStack[historyStack.length - 1];
            if (prev && JSON.stringify(prev) === JSON.stringify(snap)) return;
            historyStack.push(snap);
            if (historyStack.length > MAX_HISTORY) {
                historyStack.shift();
            }
            if (clearRedo) {
                redoStack = [];
            }
            updateHistoryButtons();
        }

        function undo() {
            if (historyStack.length <= 1) return;
            const current = historyStack.pop();
            redoStack.push(current);
            const target = historyStack[historyStack.length - 1];
            applySnapshot(target);
        }

        function redo() {
            if (redoStack.length === 0) return;
            const target = redoStack.pop();
            historyStack.push(target);
            applySnapshot(target);
        }

        function updateHistoryButtons() {
            document.getElementById('btn-undo').disabled = historyStack.length <= 1;
            document.getElementById('btn-redo').disabled = redoStack.length === 0;
        }

        window.addEventListener('keydown', (evt) => {
            if (evt.target && (evt.target.tagName === 'INPUT' || evt.target.tagName === 'TEXTAREA' || evt.target.tagName === 'SELECT')) {
                return;
            }
            if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'z') {
                evt.preventDefault();
                if (evt.shiftKey) {
                    redo();
                } else {
                    undo();
                }
            } else if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === 'y') {
                evt.preventDefault();
                redo();
            } else if (evt.key === 'Escape') {
                closeAllPopovers();
                if (selectedSourceNodeId !== null) {
                    selectedSourceNodeId = null;
                    updateSelectedIndicator();
                    render();
                }
            }
        });

        // ==========================================
        // INITIALIZATION & MODES
        // ==========================================
        function setMode(mode) {
            currentMode = mode;
            selectedSourceNodeId = null;
            updateSelectedIndicator();
            closeAllPopovers();

            const modes = ['interact', 'add-node', 'add-edge', 'weight', 'delete'];
            modes.forEach(m => {
                const btn = document.getElementById('mode-' + m);
                if (m === mode) {
                    btn.classList.remove('bg-white', 'text-[#1f2328]', 'border-[#d0d7de]', 'hover:bg-[#f6f8fa]');
                    btn.classList.add('bg-[#0969da]', 'text-white', 'border-[#0969da]');
                } else {
                    btn.classList.remove('bg-[#0969da]', 'text-white', 'border-[#0969da]');
                    btn.classList.add('bg-white', 'text-[#1f2328]', 'border-[#d0d7de]', 'hover:bg-[#f6f8fa]');
                }
            });

            const helperText = document.getElementById('helper-text');
            if (mode === 'interact') {
                helperText.innerHTML = '<strong>Tips:</strong> <em>Double-click</em> simpul untuk mengedit namanya, seret <strong>titik kontrol putih</strong> untuk melengkungkan sisi, atau klik sisi untuk mengatur bobot opsional. Copy/PNG/SVG otomatis berlatar belakang transparan.';
            } else if (mode === 'add-node') {
                helperText.innerHTML = '<strong>Mode + Simpul:</strong> Klik di mana saja pada kanvas untuk menambah simpul. <em>Double-click</em> simpul untuk mengganti namanya.';
            } else if (mode === 'add-edge') {
                helperText.innerHTML = '<strong>Mode + Sambung Edge:</strong> Klik simpul asal, lalu klik simpul tujuan untuk membuat garis penghubung tanpa bobot (klik simpul yang sama 2x untuk membuat <em>gelang / self-loop</em>).';
            } else if (mode === 'weight') {
                helperText.innerHTML = '<strong>Mode Atur Bobot:</strong> Klik pada garis sisi untuk memberi atau mengubah bobot. Kosongkan nilai dan tekan OK bila ingin sisi tanpa label bobot.';
            } else if (mode === 'delete') {
                helperText.innerHTML = '<strong>Mode Hapus:</strong> Klik pada simpul atau garis sisi mana saja untuk menghapusnya dari graf.';
            }

            render();
        }

        function toggleDirected() {
            isDirected = document.getElementById('directed-toggle').checked;
            pushHistory();
            render();
        }

        function setRepTab(tab) {
            repTab = tab;
            const btnDeg = document.getElementById('tab-degree');
            const btnMat = document.getElementById('tab-matrix');
            const divDeg = document.getElementById('rep-degree');
            const divMat = document.getElementById('rep-matrix');

            if (tab === 'degree') {
                btnDeg.classList.add('bg-white', 'text-[#1f2328]', 'shadow-2xs');
                btnDeg.classList.remove('text-[#57606a]');
                btnMat.classList.remove('bg-white', 'text-[#1f2328]', 'shadow-2xs');
                btnMat.classList.add('text-[#57606a]');
                divDeg.classList.remove('hidden');
                divMat.classList.add('hidden');
            } else {
                btnMat.classList.add('bg-white', 'text-[#1f2328]', 'shadow-2xs');
                btnMat.classList.remove('text-[#57606a]');
                btnDeg.classList.remove('bg-white', 'text-[#1f2328]', 'shadow-2xs');
                btnDeg.classList.add('text-[#57606a]');
                divMat.classList.remove('hidden');
                divDeg.classList.add('hidden');
            }
        }

        function updateSelectedIndicator() {
            const el = document.getElementById('selected-indicator');
            if (selectedSourceNodeId !== null) {
                const node = nodes.find(n => n.id === selectedSourceNodeId);
                if (node) {
                    el.textContent = `Asal: Simpul ${node.label} → Pilih tujuan...`;
                    el.classList.remove('hidden');
                    return;
                }
            }
            el.classList.add('hidden');
        }

        // ==========================================
        // POPOVER HELPERS (NODE NAME & EDGE WEIGHT)
        // ==========================================
        function positionPopoverInContainer(popoverEl, svgPoint) {
            const container = document.getElementById('canvas-container');
            const rect = container.getBoundingClientRect();
            const px = Math.max(12, Math.min(rect.width - 205, (svgPoint.x / 860) * rect.width - 85));
            const py = Math.max(12, Math.min(rect.height - 105, (svgPoint.y / 540) * rect.height - 80));
            popoverEl.style.left = `${px}px`;
            popoverEl.style.top = `${py}px`;
        }

        function openNodeNamePopover(node, svgPoint) {
            closeWeightPopover();
            editingNodeId = node.id;
            const popover = document.getElementById('node-name-popover');
            const input = document.getElementById('node-name-input');
            input.value = node.label;
            positionPopoverInContainer(popover, svgPoint);
            popover.classList.remove('hidden');
            input.focus();
            input.select();
        }

        function closeNodeNamePopover() {
            editingNodeId = null;
            document.getElementById('node-name-popover').classList.add('hidden');
        }

        function saveNodeNameFromPopover(evt) {
            evt.preventDefault();
            if (editingNodeId === null) return;
            const nextLabel = document.getElementById('node-name-input').value.trim();
            if (!nextLabel) return;
            const node = nodes.find(n => n.id === editingNodeId);
            if (node && node.label !== nextLabel) {
                node.label = nextLabel;
                pushHistory();
                render();
            }
            closeNodeNamePopover();
        }

        function openWeightPopover(edge, svgPoint) {
            closeNodeNamePopover();
            editingWeightEdgeId = edge.id;
            const u = nodes.find(n => n.id === edge.u);
            const v = nodes.find(n => n.id === edge.v);
            const labelPair = u && v ? `${u.label}${isDirected ? '→' : '–'}${v.label}` : `#${edge.id}`;

            document.getElementById('weight-popover-title').textContent = `Bobot (${labelPair})`;
            const input = document.getElementById('weight-input');
            input.value = (edge.weight !== null && edge.weight !== undefined) ? edge.weight : '';

            const popover = document.getElementById('weight-popover');
            positionPopoverInContainer(popover, svgPoint);
            popover.classList.remove('hidden');
            input.focus();
            input.select();
        }

        function closeWeightPopover() {
            editingWeightEdgeId = null;
            document.getElementById('weight-popover').classList.add('hidden');
        }

        function closeAllPopovers() {
            closeNodeNamePopover();
            closeWeightPopover();
        }

        function saveWeightFromPopover(evt) {
            evt.preventDefault();
            if (editingWeightEdgeId === null) return;
            const rawStr = document.getElementById('weight-input').value.trim();
            const edge = edges.find(e => e.id === editingWeightEdgeId);
            if (!edge) return;

            let nextWeight = null;
            if (rawStr !== '') {
                const parsed = parseFloat(rawStr);
                if (Number.isNaN(parsed)) return;
                nextWeight = parsed;
            }

            if (edge.weight !== nextWeight) {
                edge.weight = nextWeight;
                pushHistory();
                render();
            }
            closeWeightPopover();
        }

        // ==========================================
        // GRAPH MANIPULATION HELPERS
        // ==========================================
        function addNode(x, y, customLabel = null, recordHistory = true) {
            const id = nextNodeNum++;
            const label = customLabel || id.toString();
            nodes.push({ id, label, x: Math.round(x), y: Math.round(y) });
            if (recordHistory) pushHistory();
            render();
            return id;
        }

        function addEdge(uId, vId, curveOffset = null, weight = null, recordHistory = true, dashed = false) {
            const u = nodes.find(n => n.id === uId);
            const v = nodes.find(n => n.id === vId);
            if (!u || !v) return;

            const parallelCount = edges.filter(e =>
                (e.u === uId && e.v === vId) || (e.u === vId && e.v === uId)
            ).length;

            let cx, cy;
            let isCustomCurve = false;

            if (uId === vId) {
                const loopOffset = 65 + parallelCount * 25;
                cx = u.x;
                cy = u.y - loopOffset;
                isCustomCurve = true;
            } else {
                const mx = (u.x + v.x) / 2;
                const my = (u.y + v.y) / 2;
                const dx = v.x - u.x;
                const dy = v.y - u.y;
                const len = Math.hypot(dx, dy) || 1;
                const nx = -dy / len;
                const ny = dx / len;

                let offset = 0;
                if (curveOffset !== null) {
                    offset = curveOffset;
                    isCustomCurve = Math.abs(offset) > 1;
                } else if (parallelCount > 0) {
                    const sign = parallelCount % 2 === 1 ? 1 : -1;
                    const mag = Math.ceil(parallelCount / 2) * 45;
                    offset = sign * mag;
                    isCustomCurve = true;
                }

                cx = mx + nx * offset;
                cy = my + ny * offset;
            }

            edges.push({
                id: nextEdgeId++,
                u: uId,
                v: vId,
                cx: Math.round(cx),
                cy: Math.round(cy),
                isCustomCurve,
                weight: (weight === undefined) ? null : weight,
                dashed: Boolean(dashed)
            });
            if (recordHistory) pushHistory();
            render();
        }

        function deleteNode(nodeId) {
            nodes = nodes.filter(n => n.id !== nodeId);
            edges = edges.filter(e => e.u !== nodeId && e.v !== nodeId);
            if (selectedSourceNodeId === nodeId) {
                selectedSourceNodeId = null;
                updateSelectedIndicator();
            }
            pushHistory();
            render();
        }

        function deleteEdge(edgeId) {
            edges = edges.filter(e => e.id !== edgeId);
            if (editingWeightEdgeId === edgeId) closeWeightPopover();
            pushHistory();
            render();
        }

        function straightenAllEdges() {
            let changed = false;
            edges.forEach(edge => {
                const u = nodes.find(n => n.id === edge.u);
                const v = nodes.find(n => n.id === edge.v);
                if (!u || !v) return;
                if (edge.u === edge.v) {
                    const targetX = u.x;
                    const targetY = u.y - 65;
                    if (edge.cx !== targetX || edge.cy !== targetY) changed = true;
                    edge.cx = targetX;
                    edge.cy = targetY;
                    edge.isCustomCurve = true;
                } else {
                    const targetX = Math.round((u.x + v.x) / 2);
                    const targetY = Math.round((u.y + v.y) / 2);
                    if (edge.cx !== targetX || edge.cy !== targetY || edge.isCustomCurve) changed = true;
                    edge.cx = targetX;
                    edge.cy = targetY;
                    edge.isCustomCurve = false;
                }
            });
            if (changed) pushHistory();
            render();
        }

        function clearCanvas() {
            if (nodes.length === 0 && edges.length === 0) return;
            nodes = [];
            edges = [];
            nextNodeNum = 1;
            nextEdgeId = 1;
            selectedSourceNodeId = null;
            updateSelectedIndicator();
            closeAllPopovers();
            document.getElementById('preset-select').value = 'empty';
            pushHistory();
            render();
        }

        // ==========================================
        // EDUCATIONAL TREE & GRAPH PRESETS
        // ==========================================
        function loadPreset(name, recordHistory = true) {
            nodes = [];
            edges = [];
            nextNodeNum = 1;
            nextEdgeId = 1;
            selectedSourceNodeId = null;
            updateSelectedIndicator();
            closeAllPopovers();

            if (name === 'empty') {
                if (recordHistory) pushHistory();
                render();
                return;
            }

            if (name === 'tree-basic') {
                const n1 = addNode(430, 110, 'A', false);
                const n2 = addNode(270, 220, 'B', false);
                const n3 = addNode(590, 220, 'C', false);
                const n4 = addNode(180, 360, 'D', false);
                const n5 = addNode(350, 360, 'E', false);
                const n6 = addNode(510, 360, 'F', false);
                const n7 = addNode(670, 360, 'G', false);
                addEdge(n1, n2, null, null, false);
                addEdge(n1, n3, null, null, false);
                addEdge(n2, n4, null, null, false);
                addEdge(n2, n5, null, null, false);
                addEdge(n3, n6, null, null, false);
                addEdge(n3, n7, null, null, false);
            }
            else if (name === 'tree-binary') {
                const root = addNode(430, 95, 'R', false);
                const l = addNode(265, 225, 'L', false);
                const r = addNode(595, 225, 'Ri', false);
                const ll = addNode(185, 375, 'LL', false);
                const lr = addNode(345, 375, 'LR', false);
                const rl = addNode(515, 375, 'RL', false);
                const rr = addNode(675, 375, 'RR', false);
                addEdge(root, l, null, null, false);
                addEdge(root, r, null, null, false);
                addEdge(l, ll, null, null, false);
                addEdge(l, lr, null, null, false);
                addEdge(r, rl, null, null, false);
                addEdge(r, rr, null, null, false);
            }
            else if (name === 'tree-spanning') {
                const a = addNode(430, 110, '1', false);
                const b = addNode(250, 240, '2', false);
                const c = addNode(610, 240, '3', false);
                const d = addNode(310, 410, '4', false);
                const e = addNode(550, 410, '5', false);
                addEdge(a, b, null, null, false, false);
                addEdge(a, c, null, null, false, false);
                addEdge(b, d, null, null, false, false);
                addEdge(c, e, null, null, false, false);
                addEdge(b, c, null, null, false, true);
                addEdge(d, e, null, null, false, true);
            }
            else if (name === 'tree-mst') {
                const a = addNode(240, 150, 'A', false);
                const b = addNode(430, 110, 'B', false);
                const c = addNode(620, 150, 'C', false);
                const d = addNode(270, 380, 'D', false);
                const e = addNode(430, 265, 'E', false);
                const f = addNode(590, 380, 'F', false);
                addEdge(a, b, null, 4, false);
                addEdge(b, c, null, 3, false);
                addEdge(a, d, null, 2, false);
                addEdge(a, e, null, 5, false);
                addEdge(b, e, null, 1, false);
                addEdge(c, e, null, 6, false);
                addEdge(c, f, null, 2, false);
                addEdge(d, e, null, 7, false);
                addEdge(e, f, null, 4, false);
                addEdge(d, f, null, 8, false);
            }
            else if (name === 'tree-forest') {
                const t1a = addNode(230, 130, 'T1', false);
                const t1b = addNode(150, 270, 'u1', false);
                const t1c = addNode(310, 270, 'u2', false);
                const t1d = addNode(310, 410, 'u3', false);
                addEdge(t1a, t1b, null, null, false);
                addEdge(t1a, t1c, null, null, false);
                addEdge(t1c, t1d, null, null, false);

                const t2a = addNode(610, 140, 'T2', false);
                const t2b = addNode(530, 300, 'v1', false);
                const t2c = addNode(690, 300, 'v2', false);
                addEdge(t2a, t2b, null, null, false);
                addEdge(t2a, t2c, null, null, false);
            }
            else if (name === 'tree-star') {
                const center = addNode(430, 270, '0', false);
                const r = 165;
                for (let i = 0; i < 6; i++) {
                    const ang = (-90 + i * 60) * Math.PI / 180;
                    const leaf = addNode(430 + r * Math.cos(ang), 270 + r * Math.sin(ang), (i + 1).toString(), false);
                    addEdge(center, leaf, null, null, false);
                }
            }
            else if (name === 'k4-tangled') {
                const n1 = addNode(290, 140, '1', false);
                const n2 = addNode(570, 140, '2', false);
                const n3 = addNode(570, 400, '3', false);
                const n4 = addNode(290, 400, '4', false);
                addEdge(n1, n2, null, null, false);
                addEdge(n2, n3, null, null, false);
                addEdge(n3, n4, null, null, false);
                addEdge(n4, n1, null, null, false);
                addEdge(n1, n3, null, null, false);
                addEdge(n2, n4, null, null, false);
            } 
            else if (name === 'prism-10') {
                const cx = 430, cy = 275;
                const rOut = 200, rIn = 95;
                const outerIds = [];
                const innerIds = [];
                for (let i = 0; i < 5; i++) {
                    const ang = (-90 + i * 72) * Math.PI / 180;
                    outerIds.push(addNode(cx + rOut * Math.cos(ang), cy + rOut * Math.sin(ang), (i + 1).toString(), false));
                }
                for (let i = 0; i < 5; i++) {
                    const ang = (-90 + i * 72) * Math.PI / 180;
                    innerIds.push(addNode(cx + rIn * Math.cos(ang), cy + rIn * Math.sin(ang), (i + 6).toString(), false));
                }
                for (let i = 0; i < 5; i++) {
                    addEdge(outerIds[i], outerIds[(i + 1) % 5], null, null, false);
                    addEdge(innerIds[i], innerIds[(i + 1) % 5], null, null, false);
                    addEdge(outerIds[i], innerIds[i], null, null, false);
                }
            }
            else if (name === 'k5') {
                const cx = 430, cy = 280, r = 190;
                const ids = [];
                for (let i = 0; i < 5; i++) {
                    const ang = (-90 + i * 72) * Math.PI / 180;
                    ids.push(addNode(cx + r * Math.cos(ang), cy + r * Math.sin(ang), (i + 1).toString(), false));
                }
                for (let i = 0; i < 5; i++) {
                    for (let j = i + 1; j < 5; j++) {
                        addEdge(ids[i], ids[j], null, null, false);
                    }
                }
            }
            else if (name === 'k33') {
                const topX = [250, 430, 610];
                const topIds = topX.map((x, idx) => addNode(x, 140, `H${idx + 1}`, false));
                const botIds = topX.map((x, idx) => addNode(x, 400, `U${idx + 1}`, false));
                topIds.forEach(u => {
                    botIds.forEach(v => addEdge(u, v, null, null, false));
                });
            }
            else if (name === 'petersen') {
                const cx = 430, cy = 275;
                const rOut = 205, rIn = 95;
                const outIds = [];
                const inIds = [];
                for (let i = 0; i < 5; i++) {
                    const ang = (-90 + i * 72) * Math.PI / 180;
                    outIds.push(addNode(cx + rOut * Math.cos(ang), cy + rOut * Math.sin(ang), (i + 1).toString(), false));
                }
                for (let i = 0; i < 5; i++) {
                    const ang = (-90 + i * 72) * Math.PI / 180;
                    inIds.push(addNode(cx + rIn * Math.cos(ang), cy + rIn * Math.sin(ang), (i + 6).toString(), false));
                }
                for (let i = 0; i < 5; i++) {
                    addEdge(outIds[i], outIds[(i + 1) % 5], null, null, false);
                    addEdge(outIds[i], inIds[i], null, null, false);
                    addEdge(inIds[i], inIds[(i + 2) % 5], null, null, false);
                }
            }

            if (recordHistory) pushHistory();
            render();
        }

        // ==========================================
        // BEZIER GEOMETRY & CROSSING DETECTION
        // ==========================================
        function getEdgeCurvePoints(edge) {
            const u = nodes.find(n => n.id === edge.u);
            const v = nodes.find(n => n.id === edge.v);
            if (!u || !v) return null;

            if (edge.u === edge.v) {
                const dx = edge.cx - u.x;
                const dy = edge.cy - u.y;
                const dist = Math.hypot(dx, dy) || 1;
                const ux = dx / dist;
                const uy = dy / dist;
                const px = -uy * (dist * 0.65);
                const py = ux * (dist * 0.65);

                const c1 = { x: u.x + dx * 1.35 + px, y: u.y + dy * 1.35 + py };
                const c2 = { x: u.x + dx * 1.35 - px, y: u.y + dy * 1.35 - py };
                const handlePos = { x: edge.cx, y: edge.cy };
                const d = `M ${u.x} ${u.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${u.x} ${u.y}`;
                const labelPos = { x: u.x + dx * 1.15, y: u.y + dy * 1.15 };

                const pts = [];
                const steps = 24;
                for (let i = 0; i <= steps; i++) {
                    const t = i / steps;
                    const mt = 1 - t;
                    const x = mt*mt*mt*u.x + 3*mt*mt*t*c1.x + 3*mt*t*t*c2.x + t*t*t*u.x;
                    const y = mt*mt*mt*u.y + 3*mt*mt*t*c1.y + 3*mt*t*t*c2.y + t*t*t*u.y;
                    pts.push({ x, y });
                }
                return { d, handlePos, labelPos, pts, isLoop: true, u, v };
            } else {
                const handlePos = { x: edge.cx, y: edge.cy };
                const ctrlX = 2 * edge.cx - 0.5 * (u.x + v.x);
                const ctrlY = 2 * edge.cy - 0.5 * (u.y + v.y);
                const d = `M ${u.x} ${u.y} Q ${ctrlX} ${ctrlY} ${v.x} ${v.y}`;

                const dx = v.x - u.x;
                const dy = v.y - u.y;
                const len = Math.hypot(dx, dy) || 1;
                const nx = -dy / len;
                const ny = dx / len;
                const labelPos = {
                    x: handlePos.x + nx * 13,
                    y: handlePos.y + ny * 13
                };

                const pts = [];
                const steps = 20;
                for (let i = 0; i <= steps; i++) {
                    const t = i / steps;
                    const mt = 1 - t;
                    const x = mt * mt * u.x + 2 * mt * t * ctrlX + t * t * v.x;
                    const y = mt * mt * u.y + 2 * mt * t * ctrlY + t * t * v.y;
                    pts.push({ x, y });
                }
                return { d, handlePos, labelPos, ctrl: { x: ctrlX, y: ctrlY }, pts, isLoop: false, u, v };
            }
        }

        function segmentIntersect(p1, p2, p3, p4) {
            const denom = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y);
            if (Math.abs(denom) < 1e-6) return null;
            const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / denom;
            const ub = ((p2.x - p1.x) * (p1.y - p3.y) - (p2.y - p1.y) * (p1.x - p3.x)) / denom;
            if (ua > 0 && ua < 1 && ub > 0 && ub < 1) {
                return {
                    x: p1.x + ua * (p2.x - p1.x),
                    y: p1.y + ua * (p2.y - p1.y)
                };
            }
            return null;
        }

        function detectAllCrossings(edgeGeometries) {
            const crossingEdgeIds = new Set();
            const crossingPoints = [];
            const nodeRadiusSq = 18 * 18;

            for (let i = 0; i < edgeGeometries.length; i++) {
                for (let j = i + 1; j < edgeGeometries.length; j++) {
                    const g1 = edgeGeometries[i];
                    const g2 = edgeGeometries[j];

                    for (let a = 0; a < g1.pts.length - 1; a++) {
                        for (let b = 0; b < g2.pts.length - 1; b++) {
                            const pt = segmentIntersect(g1.pts[a], g1.pts[a + 1], g2.pts[b], g2.pts[b + 1]);
                            if (pt) {
                                const nearEndpoint = nodes.some(n => {
                                    const dx = pt.x - n.x;
                                    const dy = pt.y - n.y;
                                    return (dx * dx + dy * dy) < nodeRadiusSq;
                                });
                                if (!nearEndpoint) {
                                    crossingEdgeIds.add(g1.edge.id);
                                    crossingEdgeIds.add(g2.edge.id);
                                    const duplicate = crossingPoints.some(cp => Math.hypot(cp.x - pt.x, cp.y - pt.y) < 12);
                                    if (!duplicate) {
                                        crossingPoints.push(pt);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            return { crossingEdgeIds, crossingPoints };
        }

        // ==========================================
        // RENDER ENGINE
        // ==========================================
        function render() {
            guidesLayer.innerHTML = '';
            edgesLayer.innerHTML = '';
            crossingsLayer.innerHTML = '';
            handlesLayer.innerHTML = '';
            weightsLayer.innerHTML = '';
            nodesLayer.innerHTML = '';

            const edgeGeometries = edges.map(edge => {
                const geom = getEdgeCurvePoints(edge);
                return { edge, ...geom };
            }).filter(g => g.pts);

            const { crossingEdgeIds, crossingPoints } = detectAllCrossings(edgeGeometries);

            edgeGeometries.forEach(item => {
                const { edge, d, handlePos, labelPos, isLoop } = item;
                const isCrossing = crossingEdgeIds.has(edge.id);
                const strokeColor = isCrossing ? '#cf222e' : (edge.dashed ? '#656d76' : '#1f2328');

                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', d);
                path.setAttribute('fill', 'none');
                path.setAttribute('stroke', strokeColor);
                path.setAttribute('stroke-width', isCrossing ? '2.5' : (edge.dashed ? '1.8' : '2'));
                path.setAttribute('stroke-linecap', 'round');
                path.setAttribute('class', 'edge-line');
                if (edge.dashed && !isCrossing) {
                    path.setAttribute('stroke-dasharray', '6 5');
                }

                if (isDirected) {
                    if (isLoop) {
                        path.setAttribute('marker-end', 'url(#arrow-loop)');
                    } else {
                        path.setAttribute('marker-end', isCrossing ? 'url(#arrow-crossing)' : 'url(#arrow-normal)');
                    }
                }
                edgesLayer.appendChild(path);

                const hitPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                hitPath.setAttribute('d', d);
                hitPath.setAttribute('fill', 'none');
                hitPath.setAttribute('class', 'edge-hitarea');
                hitPath.addEventListener('click', (evt) => {
                    evt.stopPropagation();
                    if (currentMode === 'delete') {
                        deleteEdge(edge.id);
                    } else if (currentMode === 'weight' || currentMode === 'interact') {
                        openWeightPopover(edge, getSVGCoords(evt));
                    }
                });
                edgesLayer.appendChild(hitPath);

                if (currentMode === 'interact') {
                    const handle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                    handle.setAttribute('cx', handlePos.x);
                    handle.setAttribute('cy', handlePos.y);
                    handle.setAttribute('r', activeHandleEdgeId === edge.id ? '6.5' : '5');
                    handle.setAttribute('fill', activeHandleEdgeId === edge.id ? '#0969da' : '#ffffff');
                    handle.setAttribute('stroke', isCrossing ? '#cf222e' : '#0969da');
                    handle.setAttribute('stroke-width', '2');
                    handle.setAttribute('class', 'control-handle');
                    handle.dataset.edgeId = edge.id;

                    const startHandleDrag = (evt) => {
                        evt.stopPropagation();
                        evt.preventDefault();
                        closeAllPopovers();
                        activeHandleEdgeId = edge.id;
                        dragState = { type: 'handle', id: edge.id, moved: false };
                        render();
                    };
                    handle.addEventListener('mousedown', startHandleDrag);
                    handle.addEventListener('touchstart', startHandleDrag, { passive: false });

                    handlesLayer.appendChild(handle);
                }

                // Render weight badge ONLY when edge has a non-null weight
                if (edge.weight !== null && edge.weight !== undefined) {
                    const wTextStr = formatNum(edge.weight);
                    const boxW = Math.max(20, wTextStr.length * 7.5 + 10);
                    const boxH = 18;

                    const wg = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                    wg.setAttribute('class', 'weight-badge');

                    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
                    rect.setAttribute('x', labelPos.x - boxW / 2);
                    rect.setAttribute('y', labelPos.y - boxH / 2);
                    rect.setAttribute('width', boxW);
                    rect.setAttribute('height', boxH);
                    rect.setAttribute('rx', '4');
                    rect.setAttribute('fill', editingWeightEdgeId === edge.id ? '#ddf4ff' : '#ffffff');
                    rect.setAttribute('stroke', editingWeightEdgeId === edge.id ? '#0969da' : (isCrossing ? '#cf222e' : '#57606a'));
                    rect.setAttribute('stroke-width', '1.3');

                    const wText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                    wText.setAttribute('x', labelPos.x);
                    wText.setAttribute('y', labelPos.y + 3.5);
                    wText.setAttribute('text-anchor', 'middle');
                    wText.setAttribute('font-size', '10.5');
                    wText.setAttribute('font-weight', '700');
                    wText.setAttribute('fill', editingWeightEdgeId === edge.id ? '#0969da' : '#1f2328');
                    wText.setAttribute('class', 'mono pointer-events-none select-none');
                    wText.textContent = wTextStr;

                    wg.addEventListener('click', (evt) => {
                        evt.stopPropagation();
                        if (currentMode === 'delete') {
                            deleteEdge(edge.id);
                        } else {
                            openWeightPopover(edge, getSVGCoords(evt));
                        }
                    });

                    wg.appendChild(rect);
                    wg.appendChild(wText);
                    weightsLayer.appendChild(wg);
                }
            });

            crossingPoints.forEach(pt => {
                const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                ring.setAttribute('cx', pt.x);
                ring.setAttribute('cy', pt.y);
                ring.setAttribute('r', '5.5');
                ring.setAttribute('fill', '#ffebe9');
                ring.setAttribute('stroke', '#cf222e');
                ring.setAttribute('stroke-width', '2');
                crossingsLayer.appendChild(ring);
            });

            nodes.forEach(node => {
                const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                g.setAttribute('class', 'node-group');

                const isSelectedSource = selectedSourceNodeId === node.id;
                const radius = Math.max(15, node.label.length * 4 + 10);

                if (isSelectedSource) {
                    const halo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                    halo.setAttribute('cx', node.x);
                    halo.setAttribute('cy', node.y);
                    halo.setAttribute('r', (radius + 6).toString());
                    halo.setAttribute('fill', 'none');
                    halo.setAttribute('stroke', '#0969da');
                    halo.setAttribute('stroke-width', '2');
                    halo.setAttribute('stroke-dasharray', '4 2');
                    g.appendChild(halo);
                }

                const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                circle.setAttribute('cx', node.x);
                circle.setAttribute('cy', node.y);
                circle.setAttribute('r', radius.toString());
                circle.setAttribute('fill', currentMode === 'delete' ? '#cf222e' : (editingNodeId === node.id ? '#0550ae' : (isSelectedSource ? '#0550ae' : '#0969da')));
                circle.setAttribute('stroke', '#ffffff');
                circle.setAttribute('stroke-width', '2.5');

                const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                text.setAttribute('x', node.x);
                text.setAttribute('y', node.y + 4);
                text.setAttribute('text-anchor', 'middle');
                text.setAttribute('fill', '#ffffff');
                text.setAttribute('font-size', '11.5');
                text.setAttribute('font-weight', '700');
                text.setAttribute('class', 'mono pointer-events-none select-none');
                text.textContent = node.label;

                const handleNodeDown = (evt) => {
                    evt.stopPropagation();
                    if (currentMode === 'delete') {
                        closeAllPopovers();
                        deleteNode(node.id);
                        return;
                    }
                    if (currentMode === 'add-edge') {
                        closeAllPopovers();
                        if (selectedSourceNodeId === null) {
                            selectedSourceNodeId = node.id;
                            updateSelectedIndicator();
                            render();
                        } else {
                            addEdge(selectedSourceNodeId, node.id);
                            selectedSourceNodeId = null;
                            updateSelectedIndicator();
                        }
                        return;
                    }
                    evt.preventDefault();
                    const pt = getSVGCoords(evt);
                    dragState = {
                        type: 'node',
                        id: node.id,
                        offsetX: pt.x - node.x,
                        offsetY: pt.y - node.y,
                        moved: false
                    };
                };

                const handleNodeDblClick = (evt) => {
                    evt.stopPropagation();
                    evt.preventDefault();
                    dragState = null;
                    openNodeNamePopover(node, getSVGCoords(evt));
                };

                g.addEventListener('mousedown', handleNodeDown);
                g.addEventListener('touchstart', handleNodeDown, { passive: false });
                g.addEventListener('dblclick', handleNodeDblClick);

                g.appendChild(circle);
                g.appendChild(text);
                nodesLayer.appendChild(g);
            });

            updateAnalytics(crossingPoints.length);
            updateAlgoNodeSelects();
            applyAlgoHighlights();
            saveToLocalStorage();
        }

        // ==========================================
        // CANVAS POINTER EVENTS (ADD & DRAG)
        // ==========================================
        function getSVGCoords(evt) {
            const pt = svg.createSVGPoint();
            const clientX = evt.touches && evt.touches.length ? evt.touches[0].clientX : (evt.changedTouches && evt.changedTouches.length ? evt.changedTouches[0].clientX : evt.clientX);
            const clientY = evt.touches && evt.touches.length ? evt.touches[0].clientY : (evt.changedTouches && evt.changedTouches.length ? evt.changedTouches[0].clientY : evt.clientY);
            pt.x = clientX;
            pt.y = clientY;
            return pt.matrixTransform(svg.getScreenCTM().inverse());
        }

        svg.addEventListener('mousedown', (evt) => {
            if (evt.target === svg || evt.target.id === 'bg-rect') {
                closeAllPopovers();
                if (currentMode === 'add-node' || currentMode === 'interact') {
                    const pt = getSVGCoords(evt);
                    addNode(pt.x, pt.y);
                } else if (currentMode === 'add-edge' && selectedSourceNodeId !== null) {
                    selectedSourceNodeId = null;
                    updateSelectedIndicator();
                    render();
                }
            }
        });

        function handlePointerMove(evt) {
            if (!dragState) return;
            evt.preventDefault();
            const pt = getSVGCoords(evt);
            const clampedX = Math.max(22, Math.min(838, Math.round(pt.x)));
            const clampedY = Math.max(22, Math.min(518, Math.round(pt.y)));

            if (dragState.type === 'node') {
                const node = nodes.find(n => n.id === dragState.id);
                if (node) {
                    const newX = Math.max(22, Math.min(838, Math.round(pt.x - dragState.offsetX)));
                    const newY = Math.max(22, Math.min(518, Math.round(pt.y - dragState.offsetY)));
                    const dx = newX - node.x;
                    const dy = newY - node.y;
                    if (dx !== 0 || dy !== 0) {
                        dragState.moved = true;
                        node.x = newX;
                        node.y = newY;

                        edges.forEach(edge => {
                            if (edge.u === node.id && edge.v === node.id) {
                                edge.cx += dx;
                                edge.cy += dy;
                            } else if (edge.u === node.id || edge.v === node.id) {
                                if (!edge.isCustomCurve) {
                                    const u = nodes.find(n => n.id === edge.u);
                                    const v = nodes.find(n => n.id === edge.v);
                                    if (u && v) {
                                        edge.cx = Math.round((u.x + v.x) / 2);
                                        edge.cy = Math.round((u.y + v.y) / 2);
                                    }
                                } else {
                                    edge.cx += Math.round(dx * 0.5);
                                    edge.cy += Math.round(dy * 0.5);
                                }
                            }
                        });
                        render();
                    }
                }
            } else if (dragState.type === 'handle') {
                const edge = edges.find(e => e.id === dragState.id);
                if (edge) {
                    if (edge.cx !== clampedX || edge.cy !== clampedY) {
                        dragState.moved = true;
                        edge.cx = clampedX;
                        edge.cy = clampedY;
                        edge.isCustomCurve = true;
                        render();
                    }
                }
            }
        }

        function handlePointerUp() {
            if (dragState) {
                const didMove = dragState.moved;
                dragState = null;
                activeHandleEdgeId = null;
                if (didMove) {
                    pushHistory();
                }
                render();
            }
        }

        window.addEventListener('mousemove', handlePointerMove, { passive: false });
        window.addEventListener('touchmove', handlePointerMove, { passive: false });
        window.addEventListener('mouseup', handlePointerUp);
        window.addEventListener('touchend', handlePointerUp);

        // ==========================================
        // GRAPH THEORY ANALYTICS ENGINE
        // ==========================================
        function countConnectedComponents() {
            if (nodes.length === 0) return 0;
            const visited = new Set();
            const adj = new Map();
            nodes.forEach(n => adj.set(n.id, []));
            edges.forEach(e => {
                if (adj.has(e.u) && adj.has(e.v)) {
                    adj.get(e.u).push(e.v);
                    adj.get(e.v).push(e.u);
                }
            });

            let components = 0;
            nodes.forEach(n => {
                if (!visited.has(n.id)) {
                    components++;
                    const queue = [n.id];
                    visited.add(n.id);
                    while (queue.length > 0) {
                        const curr = queue.shift();
                        adj.get(curr).forEach(nxt => {
                            if (!visited.has(nxt)) {
                                visited.add(nxt);
                                queue.push(nxt);
                            }
                        });
                    }
                }
            });
            return components;
        }

        function updateAnalytics(crossingCount) {
            const n = nodes.length;
            const e = edges.length;
            const comp = countConnectedComponents();
            const weightedEdges = edges.filter(edge => edge.weight !== null && edge.weight !== undefined);
            const totalWeight = weightedEdges.reduce((acc, edge) => acc + edge.weight, 0);

            document.getElementById('metric-n').textContent = n;
            document.getElementById('metric-e').textContent = e;
            document.getElementById('metric-comp').textContent = comp;

            const wBadge = document.getElementById('weight-sum-badge');
            if (weightedEdges.length === 0) {
                wBadge.textContent = 'Total Bobot: -';
            } else {
                wBadge.textContent = `Total Bobot: ${formatNum(totalWeight)}`;
            }

            let hasLoop = false;
            let hasParallel = false;
            const pairSet = new Set();
            edges.forEach(edge => {
                if (edge.u === edge.v) hasLoop = true;
                const key = isDirected ? `${edge.u}->${edge.v}` : [edge.u, edge.v].sort().join('-');
                if (pairSet.has(key)) hasParallel = true;
                pairSet.add(key);
            });

            const typeBadge = document.getElementById('graph-type-badge');
            const isTree = !isDirected && !hasLoop && !hasParallel && n > 0 && comp === 1 && e === n - 1;
            const isForest = !isDirected && !hasLoop && !hasParallel && n > 0 && comp > 1 && e === n - comp;

            if (isTree) {
                typeBadge.textContent = 'Tree (Pohon)';
            } else if (isForest) {
                typeBadge.textContent = `Forest (${comp} Tree)`;
            } else if (hasLoop) {
                typeBadge.textContent = isDirected ? 'Digraf + Gelang' : 'Graf Semu (Loop)';
            } else if (hasParallel) {
                typeBadge.textContent = isDirected ? 'Digraf Ganda' : 'Graf Ganda';
            } else {
                typeBadge.textContent = isDirected ? 'Graf Berarah' : 'Graf Sederhana';
            }

            const pBar = document.getElementById('planarity-bar');
            const pDot = document.getElementById('planarity-dot');
            const pStatus = document.getElementById('planarity-status');
            const cBadge = document.getElementById('crossing-badge');

            if (n === 0) {
                pBar.className = 'px-4 py-2.5 border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium bg-[#f6f8fa] text-[#57606a]';
                pDot.className = 'w-2.5 h-2.5 rounded-full bg-[#656d76]';
                pStatus.textContent = 'Kanvas Kosong — Klik kanvas untuk menambah simpul atau pilih Preset';
                cBadge.className = 'mono text-xs px-2 py-0.5 rounded bg-white/80 border border-[#d0d7de] font-semibold';
                cBadge.textContent = 'Perpotongan: 0';
            } else if (crossingCount === 0) {
                pBar.className = 'px-4 py-2.5 border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium bg-[#dafbe1] text-[#116329]';
                pDot.className = 'w-2.5 h-2.5 rounded-full bg-[#1a7f37]';
                pStatus.textContent = 'Graf Bidang Valid (Plane Graph) — 0 Perpotongan Sisi!';
                cBadge.className = 'mono text-xs px-2 py-0.5 rounded bg-white/90 border border-[#4ac26b66] text-[#1a7f37] font-semibold';
                cBadge.textContent = 'Perpotongan: 0';
            } else {
                pBar.className = 'px-4 py-2.5 border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium bg-[#ffebe9] text-[#cf222e]';
                pDot.className = 'w-2.5 h-2.5 rounded-full bg-[#cf222e]';
                pStatus.textContent = 'Ada Sisi Bersilangan — Tarik titik putih tengah edge untuk mengurainya!';
                cBadge.className = 'mono text-xs px-2 py-0.5 rounded bg-white/90 border border-[#ff818266] text-[#cf222e] font-semibold';
                cBadge.textContent = `Perpotongan: ${crossingCount}`;
            }

            const eulerFBadge = document.getElementById('euler-f-badge');
            const eulerDetail = document.getElementById('euler-detail');
            const eulerIneq = document.getElementById('euler-ineq');

            if (n >= 3 && e > 2 && !hasLoop && !hasParallel) {
                const maxEdges = 3 * n - 6;
                const holds = e <= maxEdges;
                eulerIneq.textContent = `${e} ≤ ${maxEdges} (${holds ? 'Memenuhi' : 'Melanggar!'})`;
                eulerIneq.className = `mono font-semibold ${holds ? 'text-[#1a7f37]' : 'text-[#cf222e]'}`;
            } else {
                eulerIneq.textContent = n < 3 ? 'Butuh n ≥ 3' : 'Khusus graf sederhana';
                eulerIneq.className = 'mono font-medium text-[#656d76]';
            }

            if (n === 0) {
                eulerFBadge.textContent = 'f = 0';
                eulerDetail.textContent = 'Belum ada simpul pada bidang.';
            } else if (crossingCount > 0) {
                eulerFBadge.textContent = 'f = ?';
                eulerDetail.textContent = 'Urai dulu semua perpotongan sisi hingga menjadi Graf Bidang (0 crossings) untuk menghitung wilayah (f).';
            } else if (comp > 1) {
                const fDisc = 1 + comp - n + e;
                eulerFBadge.textContent = `f = ${fDisc}`;
                eulerDetail.innerHTML = `Graf tak-terhubung (${comp} komponen). Rumus umum: <span class="mono font-semibold">n - e + f = ${comp + 1}</span> → terbentuk <strong>${fDisc} wilayah</strong>.`;
            } else {
                const f = 2 - n + e;
                eulerFBadge.textContent = `f = ${f}`;
                eulerDetail.innerHTML = `Terhubung & tanpa silangan: <span class="mono font-semibold">${n} - ${e} + ${f} = 2</span> → terbentuk <strong>${f} wilayah</strong> (termasuk area luar).`;
            }

            const degMap = new Map();
            const inDegMap = new Map();
            const outDegMap = new Map();
            nodes.forEach(node => {
                degMap.set(node.id, 0);
                inDegMap.set(node.id, 0);
                outDegMap.set(node.id, 0);
            });

            edges.forEach(edge => {
                if (isDirected) {
                    outDegMap.set(edge.u, (outDegMap.get(edge.u) || 0) + 1);
                    inDegMap.set(edge.v, (inDegMap.get(edge.v) || 0) + 1);
                    degMap.set(edge.u, (degMap.get(edge.u) || 0) + 1);
                    degMap.set(edge.v, (degMap.get(edge.v) || 0) + 1);
                } else {
                    degMap.set(edge.u, (degMap.get(edge.u) || 0) + 1);
                    degMap.set(edge.v, (degMap.get(edge.v) || 0) + 1);
                }
            });

            let totalDeg = 0;
            const oddNodes = [];
            nodes.forEach(node => {
                const d = degMap.get(node.id);
                totalDeg += d;
                if (d % 2 !== 0) oddNodes.push(node.label);
            });
            document.getElementById('total-degree').textContent = totalDeg;

            const eulTitle = document.getElementById('eulerian-title');
            const eulDesc = document.getElementById('eulerian-desc');

            if (n === 0 || e === 0) {
                eulTitle.textContent = 'Belum Ada Sisi';
                eulTitle.className = 'text-xs sm:text-sm font-bold text-[#57606a]';
                eulDesc.textContent = 'Tambahkan sisi untuk menganalisis Lintasan/Sirkuit Euler.';
            } else if (isDirected) {
                let balanced = 0, startCand = 0, endCand = 0, unbalanced = 0;
                nodes.forEach(node => {
                    const ind = inDegMap.get(node.id);
                    const outd = outDegMap.get(node.id);
                    if (ind === outd) balanced++;
                    else if (outd - ind === 1) startCand++;
                    else if (ind - outd === 1) endCand++;
                    else unbalanced++;
                });
                if (comp === 1 && unbalanced === 0 && startCand === 0 && endCand === 0) {
                    eulTitle.textContent = 'Graf Berarah Euler (Memiliki Sirkuit Euler)';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#1a7f37]';
                    eulDesc.textContent = 'Terhubung dan setiap simpul memiliki derajat-masuk = derajat-keluar.';
                } else if (comp === 1 && unbalanced === 0 && startCand === 1 && endCand === 1) {
                    eulTitle.textContent = 'Graf Berarah Semi-Euler (Lintasan Euler)';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#0969da]';
                    eulDesc.textContent = 'Terdapat 1 simpul awal (d_out - d_in = 1) dan 1 simpul akhir (d_in - d_out = 1).';
                } else {
                    eulTitle.textContent = 'Bukan Graf Euler Maupun Semi-Euler';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#cf222e]';
                    eulDesc.textContent = 'Syarat keseimbangan derajat-masuk dan derajat-keluar tidak terpenuhi.';
                }
            } else {
                if (comp > 1) {
                    eulTitle.textContent = 'Bukan Graf Euler (Graf Tak-Terhubung)';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#cf222e]';
                    eulDesc.textContent = `Graf terpisah menjadi ${comp} komponen.`;
                } else if (oddNodes.length === 0) {
                    eulTitle.textContent = 'Graf Euler (Memiliki Sirkuit Euler)';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#1a7f37]';
                    eulDesc.textContent = 'Semua simpul berderajat genap (0 simpul ganjil). Bisa mulai dan kembali ke titik awal melewati semua sisi 1x.';
                } else if (oddNodes.length === 2) {
                    eulTitle.textContent = 'Graf Semi-Euler (Memiliki Lintasan Euler)';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#0969da]';
                    eulDesc.textContent = `Memiliki tepat 2 simpul berderajat ganjil (${oddNodes.join(', ')}) sebagai titik awal dan akhir.`;
                } else {
                    eulTitle.textContent = 'Bukan Euler Maupun Semi-Euler';
                    eulTitle.className = 'text-xs sm:text-sm font-bold text-[#cf222e]';
                    eulDesc.textContent = `Terdapat ${oddNodes.length} simpul berderajat ganjil (${oddNodes.join(', ')}). Maksimal hanya boleh 2 simpul ganjil.`;
                }
            }

            const tbody = document.getElementById('degree-table-body');
            const degHeader = document.getElementById('deg-col-header');
            degHeader.textContent = isDirected ? 'd_in / d_out' : 'Derajat d(v)';
            tbody.innerHTML = '';

            nodes.forEach(node => {
                const tr = document.createElement('tr');
                tr.className = 'hover:bg-[#f6f8fa]';
                const d = degMap.get(node.id);
                const isOdd = d % 2 !== 0;

                if (isDirected) {
                    const ind = inDegMap.get(node.id);
                    const outd = outDegMap.get(node.id);
                    tr.innerHTML = `
                        <td class="py-1.5 px-3 font-semibold text-[#1f2328]">${node.label}</td>
                        <td class="py-1.5 px-3 text-[#424a53]">in:${ind} / out:${outd}</td>
                        <td class="py-1.5 px-3"><span class="px-1.5 py-0.5 rounded text-[10px] ${ind === outd ? 'bg-[#dafbe1] text-[#1a7f37]' : 'bg-[#fff8c5] text-[#633c01]'}">${ind === outd ? 'Seimbang' : 'Selisih'}</span></td>
                    `;
                } else {
                    tr.innerHTML = `
                        <td class="py-1.5 px-3 font-semibold text-[#1f2328]">${node.label}</td>
                        <td class="py-1.5 px-3 text-[#424a53]">${d}</td>
                        <td class="py-1.5 px-3"><span class="px-1.5 py-0.5 rounded text-[10px] ${isOdd ? 'bg-[#ffebe9] text-[#cf222e]' : 'bg-[#dafbe1] text-[#1a7f37]'}">${isOdd ? 'Ganjil' : 'Genap'}</span></td>
                    `;
                }
                tbody.appendChild(tr);
            });

            renderAdjacencyMatrix();
        }

        function renderAdjacencyMatrix() {
            const container = document.getElementById('matrix-container');
            if (nodes.length === 0) {
                container.innerHTML = '<span class="text-[#656d76]">Belum ada simpul.</span>';
                return;
            }
            const n = nodes.length;
            const idxMap = new Map();
            nodes.forEach((node, i) => idxMap.set(node.id, i));

            const mat = Array.from({ length: n }, () => Array(n).fill(0));
            const hasEdgeMat = Array.from({ length: n }, () => Array(n).fill(false));

            edges.forEach(edge => {
                const i = idxMap.get(edge.u);
                const j = idxMap.get(edge.v);
                const valToAdd = (edge.weight !== null && edge.weight !== undefined) ? edge.weight : 1;
                if (i !== undefined && j !== undefined) {
                    mat[i][j] = hasEdgeMat[i][j] ? mat[i][j] + valToAdd : valToAdd;
                    hasEdgeMat[i][j] = true;
                    if (!isDirected && i !== j) {
                        mat[j][i] = hasEdgeMat[j][i] ? mat[j][i] + valToAdd : valToAdd;
                        hasEdgeMat[j][i] = true;
                    }
                }
            });

            let html = '<table class="border-collapse text-center"><thead><tr><th class="p-1 text-[#656d76]"></th>';
            nodes.forEach(node => {
                html += `<th class="p-1 px-2 font-bold text-[#0969da]">${node.label}</th>`;
            });
            html += '</tr></thead><tbody>';

            nodes.forEach((node, i) => {
                html += `<tr><td class="p-1 px-2 font-bold text-[#0969da] text-right">${node.label}</td>`;
                for (let j = 0; j < n; j++) {
                    const active = hasEdgeMat[i][j];
                    const val = active ? formatNum(mat[i][j]) : 0;
                    html += `<td class="p-1 px-2 border border-[#d0d7de] bg-white ${active ? 'font-bold text-[#1f2328]' : 'text-[#afb8c1]'}">${val}</td>`;
                }
                html += '</tr>';
            });
            html += '</tbody></table>';
            container.innerHTML = html;
        }

        // ==========================================
        // TRANSPARENT COPY, SVG & PNG EXPORT
        // ==========================================
        function getCleanSVGString() {
            const clone = svg.cloneNode(true);
            clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

            // Remove interactive handles, hitareas, and background grid so export is pure graph + transparent bg
            const handles = clone.querySelector('#handles-layer');
            if (handles) handles.remove();
            const guides = clone.querySelector('#guides-layer');
            if (guides) guides.remove();
            const bg = clone.querySelector('#bg-rect');
            if (bg) bg.remove();
            const defs = clone.querySelector('defs');
            const pattern = defs ? defs.querySelector('#subtle-grid') : null;
            if (pattern) pattern.remove();

            clone.querySelectorAll('.edge-hitarea').forEach(el => el.remove());
            clone.querySelectorAll('path.edge-line').forEach(p => {
                p.setAttribute('fill', 'none');
            });

            return new XMLSerializer().serializeToString(clone);
        }

        function renderTransparentCanvasImage(scale = 2) {
            return new Promise((resolve, reject) => {
                const svgStr = getCleanSVGString();
                const img = new Image();
                const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
                const url = URL.createObjectURL(svgBlob);

                img.onload = function() {
                    const canvas = document.createElement('canvas');
                    canvas.width = 860 * scale;
                    canvas.height = 540 * scale;
                    const ctx = canvas.getContext('2d');
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    URL.revokeObjectURL(url);
                    resolve(canvas);
                };
                img.onerror = function(err) {
                    URL.revokeObjectURL(url);
                    reject(err);
                };
                img.src = url;
            });
        }

        async function copyImage() {
            const labelEl = document.getElementById('copy-label');
            try {
                const canvas = await renderTransparentCanvasImage(2);
                const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

                if (navigator.clipboard && typeof ClipboardItem !== 'undefined' && blob) {
                    await navigator.clipboard.write([
                        new ClipboardItem({ 'image/png': blob })
                    ]);
                    const prevText = labelEl.textContent;
                    labelEl.textContent = 'Tersalin!';
                    setTimeout(() => { labelEl.textContent = prevText; }, 1600);
                    return;
                }
                throw new Error('Clipboard API tidak didukung');
            } catch (_) {
                exportPNG();
                const prevText = labelEl.textContent;
                labelEl.textContent = 'Diunduh';
                setTimeout(() => { labelEl.textContent = prevText; }, 1600);
            }
        }

        function exportSVG() {
            const svgStr = getCleanSVGString();
            const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `graf-${nodes.length}simpul-${edges.length}sisi.svg`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        async function exportPNG() {
            const canvas = await renderTransparentCanvasImage(2);
            const pngUrl = canvas.toDataURL('image/png');
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = `graf-${nodes.length}simpul-${edges.length}sisi.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        }

        // ==========================================
        // GRAPH ALGORITHM SIMULATOR
        // ==========================================
        let algoNodeColors = {}; // nodeId -> color hex
        let algoEdgeColors = {}; // edgeId -> color hex

        function updateAlgoNodeSelects() {
            const startSel = document.getElementById('algo-start');
            const endSel = document.getElementById('algo-end');
            if (!startSel || !endSel) return;
            const prevS = startSel.value;
            const prevE = endSel.value;
            const opts = nodes.map(n => `<option value="${n.id}">${n.label}</option>`).join('');
            startSel.innerHTML = `<option value="">Awal...</option>${opts}`;
            endSel.innerHTML = `<option value="">Tujuan...</option>${opts}`;
            if (nodes.some(n => String(n.id) === prevS)) startSel.value = prevS;
            if (nodes.some(n => String(n.id) === prevE)) endSel.value = prevE;
        }

        function resetAlgoHighlight() {
            algoNodeColors = {};
            algoEdgeColors = {};
            applyAlgoHighlights();
            const out = document.getElementById('algo-output');
            if (out) out.textContent = 'Highlight direset. Pilih algoritma dan klik Jalankan.';
        }

        function applyAlgoHighlights() {
            nodes.forEach(n => {
                const g = nodesLayer.querySelector(`g[data-id="${n.id}"]`);
                if (!g) return;
                const circle = g.querySelector('circle');
                if (!circle) return;
                if (algoNodeColors[n.id]) {
                    circle.setAttribute('fill', algoNodeColors[n.id]);
                    circle.setAttribute('stroke', '#1f2328');
                    circle.setAttribute('stroke-width', '2.5');
                }
            });
            edges.forEach(e => {
                const p = edgesLayer.querySelector(`path[data-id="${e.id}"]`);
                if (!p) return;
                if (algoEdgeColors[e.id]) {
                    p.setAttribute('stroke', algoEdgeColors[e.id]);
                    p.setAttribute('stroke-width', '3.5');
                }
            });
        }

        function getNeighbors(nodeId) {
            const res = [];
            edges.forEach(e => {
                const w = (e.weight !== null && e.weight !== undefined) ? Number(e.weight) : 1;
                if (e.u === nodeId) res.push({ to: e.v, edgeId: e.id, w });
                else if (!isDirected && e.v === nodeId) res.push({ to: e.u, edgeId: e.id, w });
            });
            return res;
        }

        function runSelectedAlgorithm() {
            if (nodes.length === 0) {
                document.getElementById('algo-output').textContent = 'Kanvas kosong. Tambahkan simpul terlebih dahulu.';
                return;
            }
            resetAlgoHighlight();
            const algo = document.getElementById('algo-select').value;
            const startId = Number(document.getElementById('algo-start').value) || nodes[0].id;
            const endId = Number(document.getElementById('algo-end').value) || nodes[nodes.length - 1].id;
            const out = document.getElementById('algo-output');
            const labelOf = id => (nodes.find(n => n.id === id)?.label || id);

            if (algo === 'bfs' || algo === 'dfs') {
                const visited = new Set();
                const order = [];
                if (algo === 'bfs') {
                    const q = [startId];
                    visited.add(startId);
                    while (q.length) {
                        const curr = q.shift();
                        order.push(curr);
                        for (const nb of getNeighbors(curr)) {
                            if (!visited.has(nb.to)) {
                                visited.add(nb.to);
                                algoEdgeColors[nb.edgeId] = '#0969da';
                                q.push(nb.to);
                            }
                        }
                    }
                } else {
                    const dfs = (u) => {
                        visited.add(u);
                        order.push(u);
                        for (const nb of getNeighbors(u)) {
                            if (!visited.has(nb.to)) {
                                algoEdgeColors[nb.edgeId] = '#8250df';
                                dfs(nb.to);
                            }
                        }
                    };
                    dfs(startId);
                }
                order.forEach((id, idx) => {
                    algoNodeColors[id] = idx === 0 ? '#dafbe1' : '#ddf4ff';
                });
                applyAlgoHighlights();
                out.innerHTML = `<strong>${algo.toUpperCase()}</strong> dari <b>${labelOf(startId)}</b>:<br>${order.map(labelOf).join(' → ')}`;
            } else if (algo === 'dijkstra') {
                const dist = {};
                const prev = {};
                const prevEdge = {};
                const unvisited = new Set(nodes.map(n => n.id));
                nodes.forEach(n => dist[n.id] = Infinity);
                dist[startId] = 0;

                while (unvisited.size) {
                    let u = null;
                    for (const id of unvisited) {
                        if (u === null || dist[id] < dist[u]) u = id;
                    }
                    if (u === null || dist[u] === Infinity) break;
                    unvisited.delete(u);
                    if (u === endId) break;
                    for (const nb of getNeighbors(u)) {
                        if (nb.w < 0) {
                            out.textContent = 'Dijkstra tidak mendukung bobot negatif.';
                            return;
                        }
                        const alt = dist[u] + nb.w;
                        if (alt < dist[nb.to]) {
                            dist[nb.to] = alt;
                            prev[nb.to] = u;
                            prevEdge[nb.to] = nb.edgeId;
                        }
                    }
                }

                if (dist[endId] === Infinity) {
                    out.textContent = `Tidak ada jalur dari ${labelOf(startId)} ke ${labelOf(endId)}.`;
                    return;
                }
                const path = [];
                let curr = endId;
                while (curr !== undefined) {
                    path.unshift(curr);
                    algoNodeColors[curr] = '#dafbe1';
                    if (prevEdge[curr]) algoEdgeColors[prevEdge[curr]] = '#1a7f37';
                    curr = prev[curr];
                }
                applyAlgoHighlights();
                out.innerHTML = `<strong>Dijkstra</strong> (${labelOf(startId)} → ${labelOf(endId)}):<br>Jalur: ${path.map(labelOf).join(' → ')}<br>Total Bobot: <b>${formatNum(dist[endId])}</b>`;
            } else if (algo === 'kruskal') {
                const parent = {};
                nodes.forEach(n => parent[n.id] = n.id);
                const find = x => parent[x] === x ? x : (parent[x] = find(parent[x]));
                const sorted = [...edges].map(e => ({
                    ...e,
                    w: (e.weight !== null && e.weight !== undefined) ? Number(e.weight) : 1
                })).sort((a, b) => a.w - b.w);
                let totalW = 0;
                const mstEdges = [];
                for (const e of sorted) {
                    const ru = find(e.u), rv = find(e.v);
                    if (ru !== rv) {
                        parent[ru] = rv;
                        mstEdges.push(e);
                        totalW += e.w;
                        algoEdgeColors[e.id] = '#1a7f37';
                        algoNodeColors[e.u] = '#dafbe1';
                        algoNodeColors[e.v] = '#dafbe1';
                    }
                }
                applyAlgoHighlights();
                out.innerHTML = `<strong>Kruskal MST:</strong> ${mstEdges.length} sisi terpilih, Total Bobot = <b>${formatNum(totalW)}</b>`;
            } else if (algo === 'coloring') {
                const palette = ['#ddf4ff', '#dafbe1', '#fff8c5', '#ffebe9', '#fbefff', '#ffeff7'];
                const colorIdx = {};
                nodes.forEach(n => {
                    const used = new Set();
                    getNeighbors(n.id).forEach(nb => {
                        if (colorIdx[nb.to] !== undefined) used.add(colorIdx[nb.to]);
                    });
                    let c = 0;
                    while (used.has(c)) c++;
                    colorIdx[n.id] = c;
                    algoNodeColors[n.id] = palette[c % palette.length];
                });
                const maxC = Math.max(...Object.values(colorIdx)) + 1;
                applyAlgoHighlights();
                out.innerHTML = `<strong>Pewarnaan Graf:</strong> Menggunakan <b>${maxC}</b> warna. ${maxC <= 2 ? '(Graf Bipartit!)' : '(Bukan Bipartit)'}`;
            }
        }

        // ==========================================
        // UX: SNAP GRID, ZOOM/PAN, LAYOUTS, PERSISTENCE, JSON/TIKZ
        // ==========================================
        let snapToGrid = false;
        let viewBoxState = { x: 0, y: 0, w: 860, h: 540 };
        let panState = null;

        function toggleSnapGrid() {
            snapToGrid = document.getElementById('snap-grid-toggle').checked;
        }

        function snapCoord(val) {
            return snapToGrid ? Math.round(val / 32) * 32 : val;
        }

        function updateViewBox() {
            svg.setAttribute('viewBox', `${viewBoxState.x} ${viewBoxState.y} ${viewBoxState.w} ${viewBoxState.h}`);
        }

        function resetZoom() {
            viewBoxState = { x: 0, y: 0, w: 860, h: 540 };
            updateViewBox();
        }

        svg.addEventListener('wheel', (evt) => {
            evt.preventDefault();
            const zoomFactor = evt.deltaY < 0 ? 0.9 : 1.1;
            const pt = getSVGCoords(evt);
            const newW = Math.min(2600, Math.max(250, viewBoxState.w * zoomFactor));
            const newH = Math.min(1800, Math.max(160, viewBoxState.h * zoomFactor));
            const scale = newW / viewBoxState.w;
            viewBoxState.x = pt.x - (pt.x - viewBoxState.x) * scale;
            viewBoxState.y = pt.y - (pt.y - viewBoxState.y) * scale;
            viewBoxState.w = newW;
            viewBoxState.h = newH;
            updateViewBox();
        }, { passive: false });

        svg.addEventListener('pointerdown', (evt) => {
            if (evt.button === 1 || (evt.button === 0 && evt.altKey)) {
                evt.preventDefault();
                panState = { startX: evt.clientX, startY: evt.clientY, origX: viewBoxState.x, origY: viewBoxState.y };
            }
        });

        window.addEventListener('pointermove', (evt) => {
            if (!panState) return;
            const rect = svg.getBoundingClientRect();
            const dx = (evt.clientX - panState.startX) * (viewBoxState.w / rect.width);
            const dy = (evt.clientY - panState.startY) * (viewBoxState.h / rect.height);
            viewBoxState.x = panState.origX - dx;
            viewBoxState.y = panState.origY - dy;
            updateViewBox();
        });

        window.addEventListener('pointerup', () => { panState = null; });

        function applyLayout(type) {
            if (!type || nodes.length === 0) return;
            const cx = 430, cy = 270;
            if (type === 'circular') {
                const r = Math.min(200, Math.max(90, nodes.length * 22));
                nodes.forEach((n, i) => {
                    const ang = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
                    n.x = cx + r * Math.cos(ang);
                    n.y = cy + r * Math.sin(ang);
                });
            } else if (type === 'grid') {
                const cols = Math.ceil(Math.sqrt(nodes.length));
                const spacing = 100;
                const startX = cx - ((cols - 1) * spacing) / 2;
                const rows = Math.ceil(nodes.length / cols);
                const startY = cy - ((rows - 1) * spacing) / 2;
                nodes.forEach((n, i) => {
                    n.x = startX + (i % cols) * spacing;
                    n.y = startY + Math.floor(i / cols) * spacing;
                });
            } else if (type === 'force') {
                for (let iter = 0; iter < 80; iter++) {
                    const disp = nodes.map(() => ({ x: 0, y: 0 }));
                    for (let i = 0; i < nodes.length; i++) {
                        for (let j = i + 1; j < nodes.length; j++) {
                            let dx = nodes[i].x - nodes[j].x;
                            let dy = nodes[i].y - nodes[j].y;
                            let dist = Math.hypot(dx, dy) || 1;
                            let rep = 9000 / (dist * dist);
                            disp[i].x += (dx / dist) * rep;
                            disp[i].y += (dy / dist) * rep;
                            disp[j].x -= (dx / dist) * rep;
                            disp[j].y -= (dy / dist) * rep;
                        }
                    }
                    edges.forEach(e => {
                        const ui = nodes.findIndex(n => n.id === e.u);
                        const vi = nodes.findIndex(n => n.id === e.v);
                        if (ui === -1 || vi === -1 || ui === vi) return;
                        let dx = nodes[vi].x - nodes[ui].x;
                        let dy = nodes[vi].y - nodes[ui].y;
                        let dist = Math.hypot(dx, dy) || 1;
                        let att = (dist - 110) * 0.06;
                        disp[ui].x += (dx / dist) * att;
                        disp[ui].y += (dy / dist) * att;
                        disp[vi].x -= (dx / dist) * att;
                        disp[vi].y -= (dy / dist) * att;
                    });
                    nodes.forEach((n, i) => {
                        n.x = Math.max(40, Math.min(820, n.x + Math.max(-18, Math.min(18, disp[i].x))));
                        n.y = Math.max(40, Math.min(500, n.y + Math.max(-18, Math.min(18, disp[i].y))));
                    });
                }
            }
            straightenAllEdges();
            pushHistory();
            render();
        }

        function saveToLocalStorage() {
            try {
                localStorage.setItem('graph_sim_state_v1', JSON.stringify(cloneState()));
            } catch (e) {}
        }

        function loadFromLocalStorage() {
            try {
                const raw = localStorage.getItem('graph_sim_state_v1');
                if (!raw) return false;
                const snap = JSON.parse(raw);
                if (snap && Array.isArray(snap.nodes) && Array.isArray(snap.edges)) {
                    applySnapshot(snap);
                    return true;
                }
            } catch (e) {}
            return false;
        }

        function exportJSON() {
            const data = JSON.stringify(cloneState(), null, 2);
            const blob = new Blob([data], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `graf-${nodes.length}simpul-${edges.length}sisi.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        function importJSON(evt) {
            const file = evt.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const snap = JSON.parse(e.target.result);
                    if (snap && Array.isArray(snap.nodes) && Array.isArray(snap.edges)) {
                        applySnapshot(snap);
                        pushHistory();
                    } else {
                        alert('Format JSON graf tidak valid.');
                    }
                } catch (err) {
                    alert('Gagal membaca file JSON.');
                }
                evt.target.value = '';
            };
            reader.readAsText(file);
        }

        async function copyTikZ() {
            const scale = 0.015;
            let lines = ['\\begin{tikzpicture}[>=stealth, node distance=2cm]'];
            nodes.forEach(n => {
                const tx = (n.x * scale).toFixed(2);
                const ty = ((540 - n.y) * scale).toFixed(2);
                lines.push(`  \\node[draw, circle, minimum size=7mm] (n${n.id}) at (${tx}, ${ty}) {${n.label}};`);
            });
            edges.forEach(e => {
                const arrow = isDirected ? '->' : '-';
                const wLabel = e.weight !== null && e.weight !== undefined ? ` node[midway, fill=white, font=\\scriptsize] {${e.weight}}` : '';
                if (e.u === e.v) {
                    lines.push(`  \\draw[${arrow}] (n${e.u}) edge[loop above]${wLabel} (n${e.v});`);
                } else {
                    lines.push(`  \\draw[${arrow}] (n${e.u}) --${wLabel} (n${e.v});`);
                }
            });
            lines.push('\\end{tikzpicture}');
            try {
                await navigator.clipboard.writeText(lines.join('\n'));
                const lbl = document.getElementById('tikz-label');
                lbl.textContent = 'Tersalin!';
                setTimeout(() => { lbl.textContent = 'TikZ'; }, 1500);
            } catch (e) {
                alert('Gagal menyalin TikZ ke clipboard.');
            }
        }

        window.addEventListener('keydown', (evt) => {
            const tag = document.activeElement?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (evt.key === '1') setMode('interact');
            else if (evt.key === '2') setMode('add-node');
            else if (evt.key === '3') setMode('add-edge');
            else if (evt.key === '4') setMode('weight');
            else if (evt.key === '5') setMode('delete');
            else if (evt.key === 'Escape') {
                selectedSourceNodeId = null;
                updateSelectedIndicator();
                closeAllPopovers();
            } else if ((evt.key === 'Delete' || evt.key === 'Backspace') && selectedSourceNodeId !== null) {
                evt.preventDefault();
                deleteNode(selectedSourceNodeId);
                selectedSourceNodeId = null;
                updateSelectedIndicator();
            }
        });

        // ==========================================
        // CODE-TO-GRAPH (PYTHON & C++) + TERMINAL
        // ==========================================
        const CODE_SAMPLES = {
            python: `# Contoh Python: Graf Berbobot & Output Terminal
set_directed(False)
nodes_list = ["A", "B", "C", "D"]
for v in nodes_list:
    add_node(v)

add_edge("A", "B", 4)
add_edge("B", "C", 3)
add_edge("C", "D", 2)
add_edge("D", "A", 5)
add_edge("A", "C", 6)

print("Graf berhasil dibuat!")
print("Jumlah simpul:", len(nodes_list))`,
            cpp: `// Contoh C++: Graf Berarah & Output Terminal
set_directed(true);
add_node("1");
add_node("2");
add_node("3");
add_node("4");

add_edge("1", "2", 10);
add_edge("2", "3", 5);
add_edge("3", "4", 8);
add_edge("4", "1", 3);

cout << "Digraph C++ selesai!" << endl;
cout << "Total sisi: " << 4 << endl;`
        };

        let backendAvailable = false;

        async function checkBackendHealth() {
            const statusEl = document.getElementById('backend-status');
            try {
                const res = await fetch('/api/health');
                if (res.ok) {
                    const data = await res.json();
                    backendAvailable = Boolean(data.ok);
                    if (statusEl) {
                        statusEl.textContent = `Backend: Terhubung (Python 3${data.cpp ? ' + g++' : ''})`;
                    }
                    return;
                }
            } catch (e) {}
            backendAvailable = false;
            if (statusEl) {
                statusEl.textContent = 'Backend: Mode Browser (Jalankan server.py untuk Python/C++ penuh)';
            }
        }

        function updateEditorGutter() {
            const ed = document.getElementById('code-editor');
            const gutter = document.getElementById('code-gutter');
            if (!ed || !gutter) return;
            const lines = (ed.value || '').split('\n').length;
            let out = '';
            for (let i = 1; i <= lines; i++) out += i + (i < lines ? '\n' : '');
            gutter.textContent = out || '1';
        }

        function updateCursorPosition() {
            const ed = document.getElementById('code-editor');
            const posEl = document.getElementById('cursor-pos');
            if (!ed || !posEl) return;
            const textBefore = ed.value.substring(0, ed.selectionStart || 0);
            const lines = textBefore.split('\n');
            posEl.textContent = `Ln ${lines.length}, Col ${lines[lines.length - 1].length + 1}`;
        }

        function switchCodeLang(lang) {
            const hint = document.getElementById('code-hint');
            const fname = document.getElementById('code-filename');
            const dot = document.getElementById('code-lang-dot');
            if (lang === 'python') {
                hint.textContent = "Python: graph = {'A':['B','C']}, add_node(), add_edge(), print()";
                if (fname) fname.textContent = 'main.py';
                if (dot) dot.style.backgroundColor = '#3572A5';
            } else {
                hint.textContent = 'C++: #include <iostream>, cin/cout, g++ -std=c++17';
                if (fname) fname.textContent = 'main.cpp';
                if (dot) dot.style.backgroundColor = '#f34b7d';
            }
            if (!isCodingMode) loadCodeSample();
            updateEditorGutter();
        }

        function loadCodeSample() {
            const lang = document.getElementById('code-lang-select').value;
            document.getElementById('code-editor').value = CODE_SAMPLES[lang] || '';
            updateEditorGutter();
        }

        function clearTerminal() {
            const term = document.getElementById('code-terminal');
            term.textContent = '';
            term.className = 'p-3 text-xs mono overflow-auto flex-1 max-h-[210px] min-h-[120px] whitespace-pre-wrap leading-relaxed text-[#7ee787]';
        }

        function appendTerminal(text, isError = false) {
            const term = document.getElementById('code-terminal');
            if (term.textContent.startsWith('Siap. Ketik kode') || term.textContent.startsWith('Mode Coding aktif')) term.textContent = '';
            if (isError) term.classList.replace('text-[#7ee787]', 'text-[#ff7b72]');
            term.textContent += (term.textContent ? '\n' : '') + text;
        }

        async function runCodeToGraph() {
            const lang = document.getElementById('code-lang-select').value;
            const code = document.getElementById('code-editor').value;
            const stdin = (document.getElementById('code-stdin') || {}).value || '';
            clearTerminal();

            if (backendAvailable) {
                try {
                    const res = await fetch('/api/run', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ lang, code, stdin })
                    });
                    const data = await res.json();
                    if (data.stdout) appendTerminal(data.stdout.trimEnd());
                    if (data.stderr) appendTerminal(data.stderr.trimEnd(), true);
                    if (!data.stdout && !data.stderr && data.exitCode === 0) {
                        appendTerminal(`[Selesai] Exit code 0`);
                    }
                    if (data.graph && Array.isArray(data.graph.nodes) && data.graph.nodes.length > 0) {
                        nodes = data.graph.nodes.map(n => ({ id: n.id, label: n.label, x: 430, y: 270 }));
                        edges = (data.graph.edges || []).map((e, i) => ({
                            id: i + 1, u: e.u, v: e.v, cx: 0, cy: 0, isCustomCurve: false, weight: e.weight ?? null
                        }));
                        isDirected = Boolean(data.graph.directed);
                        document.getElementById('directed-toggle').checked = isDirected;
                        nextNodeNum = nodes.length + 1;
                        nextEdgeId = edges.length + 1;
                        applyLayout('circular');
                    }
                    return;
                } catch (err) {
                    // Fall through to browser transpiler if server unreachable
                }
            }

            const newNodesMap = new Map();
            const newEdges = [];
            let directedFlag = isDirected;
            const logs = [];

            const ensureNode = (lbl) => {
                const key = String(lbl).trim();
                if (!key) return null;
                if (!newNodesMap.has(key)) {
                    newNodesMap.set(key, { id: newNodesMap.size + 1, label: key, x: 430, y: 270 });
                }
                return newNodesMap.get(key).id;
            };

            const api = {
                set_directed: (val) => { directedFlag = Boolean(val); },
                add_node: (lbl) => { ensureNode(lbl); },
                add_edge: (u, v, w = null) => {
                    const uid = ensureNode(u);
                    const vid = ensureNode(v);
                    if (uid && vid) {
                        newEdges.push({
                            id: newEdges.length + 1,
                            u: uid,
                            v: vid,
                            cx: 0,
                            cy: 0,
                            isCustomCurve: false,
                            weight: (w !== null && w !== undefined && w !== '') ? Number(w) : null
                        });
                    }
                },
                print: (...args) => { logs.push(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')); }
            };

            try {
                if (lang === 'python') {
                    // Transpile simple Python subset to JS
                    let jsLines = [];
                    const lines = code.split('\n');
                    let indentStack = [0];
                    for (let raw of lines) {
                        const stripped = raw.replace(/#.*$/, '');
                        if (!stripped.trim()) continue;
                        const indent = stripped.search(/\S/);
                        while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
                            indentStack.pop();
                            jsLines.push('}');
                        }
                        let line = stripped.trim()
                            .replace(/\bTrue\b/g, 'true')
                            .replace(/\bFalse\b/g, 'false')
                            .replace(/\bNone\b/g, 'null')
                            .replace(/\blen\(([^)]+)\)/g, '($1).length');

                        if (/^for\s+(\w+)\s+in\s+range\(([^)]+)\)\s*:/.test(line)) {
                            const m = line.match(/^for\s+(\w+)\s+in\s+range\(([^)]+)\)\s*:/);
                            jsLines.push(`for (let ${m[1]} = 0; ${m[1]} < ${m[2]}; ${m[1]}++) {`);
                            indentStack.push(indent + 4);
                        } else if (/^for\s+(\w+)\s+in\s+(.+)\s*:/.test(line)) {
                            const m = line.match(/^for\s+(\w+)\s+in\s+(.+)\s*:/);
                            jsLines.push(`for (const ${m[1]} of ${m[2]}) {`);
                            indentStack.push(indent + 4);
                        } else if (/^if\s+(.+)\s*:/.test(line)) {
                            const m = line.match(/^if\s+(.+)\s*:/);
                            jsLines.push(`if (${m[1]}) {`);
                            indentStack.push(indent + 4);
                        } else if (/^(\w+)\s*=\s*(.+)$/.test(line) && !line.includes('==')) {
                            jsLines.push(`var ${line};`);
                        } else {
                            jsLines.push(line + ';');
                        }
                    }
                    while (indentStack.length > 1) {
                        indentStack.pop();
                        jsLines.push('}');
                    }
                    const fn = new Function('set_directed', 'add_node', 'add_edge', 'print',
                        jsLines.join('\n') + '\nreturn { graph: typeof graph !== "undefined" ? graph : null, adj: typeof adj !== "undefined" ? adj : null, g: typeof g !== "undefined" ? g : null };'
                    );
                    const res = fn(api.set_directed, api.add_node, api.add_edge, api.print);
                    if (newNodesMap.size === 0 && res) {
                        const dict = res.graph || res.adj || res.g;
                        if (dict) extractGraphFromDict(dict, ensureNode, newEdges, directedFlag);
                    }
                } else {
                    // Transpile simple C++ subset to JS
                    let jsCode = code
                        .replace(/\/\/.*$/gm, '')
                        .replace(/\/\*[\s\S]*?\*\//g, '')
                        .replace(/^\s*#include.*$/gm, '')
                        .replace(/^\s*using\s+namespace\s+std\s*;/gm, '')
                        .replace(/\b(int|long|double|float|string|auto|bool|char)\s+/g, 'let ')
                        .replace(/cout\s*<<\s*([^;]+);/g, (_, expr) => {
                            const parts = expr.split('<<').map(s => s.trim()).filter(s => s && s !== 'endl');
                            return `print(${parts.join(', ')});`;
                        })
                        .replace(/printf\s*\(([^)]+)\)\s*;/g, 'print($1);');
                    const fn = new Function('set_directed', 'add_node', 'add_edge', 'print', jsCode);
                    fn(api.set_directed, api.add_node, api.add_edge, api.print);
                }

                nodes = Array.from(newNodesMap.values());
                edges = newEdges;
                isDirected = directedFlag;
                document.getElementById('directed-toggle').checked = isDirected;
                nextNodeNum = nodes.length + 1;
                nextEdgeId = edges.length + 1;

                if (nodes.length > 0) {
                    applyLayout('circular');
                } else {
                    render();
                }

                if (logs.length > 0) {
                    logs.forEach(l => appendTerminal(l));
                } else {
                    appendTerminal(`[OK] Graf diperbarui: ${nodes.length} simpul, ${edges.length} sisi.`);
                }
            } catch (err) {
                appendTerminal(`[Error] ${err.message}`, true);
            }
        }

        let codeDebounceTimer = null;
        document.getElementById('code-editor').addEventListener('input', () => {
            if (!document.getElementById('auto-run-code').checked) return;
            clearTimeout(codeDebounceTimer);
            codeDebounceTimer = setTimeout(runCodeToGraph, 500);
        });

        document.getElementById('code-editor').addEventListener('keydown', (evt) => {
            if (evt.key === 'Tab') {
                evt.preventDefault();
                const el = evt.target;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                el.value = el.value.substring(0, start) + '    ' + el.value.substring(end);
                el.selectionStart = el.selectionEnd = start + 4;
            }
        });

        // ==========================================
        // MODE CODING (PROGRAMIZ-STYLE DARK MODE)
        // ==========================================
        let isCodingMode = false;

        function toggleCodingMode() {
            isCodingMode = !isCodingMode;
            const btn = document.getElementById('btn-coding-mode');
            const main = document.querySelector('main');
            const leftWs = document.getElementById('left-workspace');
            const canvasCard = document.getElementById('canvas-card');
            const codePanel = document.getElementById('code-panel');

            if (isCodingMode) {
                document.body.classList.add('coding-mode');
                btn.innerHTML = '<span>✕ Keluar Mode Coding</span>';
                btn.classList.replace('bg-[#24292f]', 'bg-[#cf222e]');
                btn.classList.replace('border-[#24292f]', 'border-[#cf222e]');

                let rightPane = document.getElementById('right-coding-pane');
                if (!rightPane) {
                    rightPane = document.createElement('div');
                    rightPane.id = 'right-coding-pane';
                    main.appendChild(rightPane);
                }
                rightPane.appendChild(canvasCard);

                // Start from scratch (0)
                document.getElementById('code-editor').value = '';
                clearTerminal();
                appendTerminal('Mode Coding aktif. Mulai ketik kode dari 0 (misal: graph = {\'A\': [\'B\',\'C\']})...');
            } else {
                document.body.classList.remove('coding-mode');
                btn.innerHTML = '<span>&lt;/&gt; Mode Coding</span>';
                btn.classList.replace('bg-[#cf222e]', 'bg-[#24292f]');
                btn.classList.replace('border-[#cf222e]', 'border-[#24292f]');

                leftWs.insertBefore(canvasCard, codePanel);
                const rightPane = document.getElementById('right-coding-pane');
                if (rightPane) rightPane.remove();
            }
        }

        function extractGraphFromDict(obj, ensureNode, newEdges, directed) {
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
            const keys = Object.keys(obj);
            if (keys.length === 0) return false;
            const seenUndirected = new Set();
            keys.forEach(u => {
                const uid = ensureNode(u);
                const neighbors = obj[u];
                if (Array.isArray(neighbors)) {
                    neighbors.forEach(item => {
                        let v = item, w = null;
                        if (Array.isArray(item) && item.length >= 2) {
                            v = item[0];
                            w = item[1];
                        }
                        const vid = ensureNode(v);
                        if (!uid || !vid) return;
                        if (!directed) {
                            const pair = uid < vid ? `${uid}-${vid}` : `${vid}-${uid}`;
                            if (seenUndirected.has(pair)) return;
                            seenUndirected.add(pair);
                        }
                        newEdges.push({ id: newEdges.length + 1, u: uid, v: vid, cx: 0, cy: 0, isCustomCurve: false, weight: w !== null ? Number(w) : null });
                    });
                } else if (neighbors && typeof neighbors === 'object') {
                    Object.entries(neighbors).forEach(([v, w]) => {
                        const vid = ensureNode(v);
                        if (!uid || !vid) return;
                        if (!directed) {
                            const pair = uid < vid ? `${uid}-${vid}` : `${vid}-${uid}`;
                            if (seenUndirected.has(pair)) return;
                            seenUndirected.add(pair);
                        }
                        newEdges.push({ id: newEdges.length + 1, u: uid, v: vid, cx: 0, cy: 0, isCustomCurve: false, weight: w !== null ? Number(w) : null });
                    });
                }
            });
            return true;
        }

        // Start app on window load with empty canvas or saved state
        window.onload = function() {
            setMode('interact');
            if (!loadFromLocalStorage()) {
                loadPreset('empty', false);
            }
            historyStack = [cloneState()];
            redoStack = [];
            updateHistoryButtons();
            loadCodeSample();
            checkBackendHealth();

            const ed = document.getElementById('code-editor');
            const gutter = document.getElementById('code-gutter');
            if (ed && gutter) {
                ed.addEventListener('input', () => { updateEditorGutter(); updateCursorPosition(); });
                ed.addEventListener('click', updateCursorPosition);
                ed.addEventListener('keyup', updateCursorPosition);
                ed.addEventListener('scroll', () => { gutter.scrollTop = ed.scrollTop; });
                ed.addEventListener('keydown', (evt) => {
                    if ((evt.ctrlKey || evt.metaKey) && evt.key === 'Enter') {
                        evt.preventDefault();
                        runCodeToGraph();
                    }
                });
            }
        };
