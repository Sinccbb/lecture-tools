/**
 * CircuitSolver Engine
 * Mesin analisis & simulasi rangkaian listrik DC menggunakan metode Modified Nodal Analysis (MNA).
 * Menghitung tegangan simpul, arus cabang, status saklar, dan pembacaan multimeter digital.
 */

class CircuitSolver {
  /**
   * Mengurai teks nilai komponen (misal: "10 \Omega", "2.2 k\Omega", "12 V", "50 mA")
   * menjadi angka numerik murni.
   */
  static parseValue(valStr, defaultValue = 1) {
    if (typeof valStr === 'number') return valStr;
    if (!valStr || typeof valStr !== 'string') return defaultValue;

    // Bersihkan format LaTeX ($...$, \text{}, \Omega, dll.)
    let clean = valStr
      .replace(/\$/g, '')
      .replace(/\\text\{([^}]*)\}/g, '$1')
      .replace(/\\Omega/g, 'ohm')
      .replace(/\\mu/g, 'u')
      .replace(/\\/g, '')
      .trim();

    // Regex ekstraksi angka dan satuan prefix
    const match = clean.match(/^([-+]?[0-9]*\.?[0-9]+)\s*([a-zA-Z]*)/);
    if (!match) return defaultValue;

    let num = parseFloat(match[1]);
    if (isNaN(num)) return defaultValue;

    const unit = match[2].toLowerCase();

    // Awalan SI
    if (unit.startsWith('p')) num *= 1e-12; // piko
    else if (unit.startsWith('n')) num *= 1e-9; // nano
    else if (unit.startsWith('u') || unit.startsWith('µ')) num *= 1e-6; // mikro
    else if (unit.startsWith('m') && !unit.startsWith('meg')) num *= 1e-3; // mili
    else if (unit.startsWith('k')) num *= 1e3; // kilo
    else if (unit.startsWith('meg') || unit.startsWith('m') && unit.includes('ohm') && num < 100) num *= 1e6; // mega
    else if (unit.startsWith('g')) num *= 1e9; // giga

    return num;
  }

  /**
   * Menjalankan simulasi DC rangkaian
   * @param {Object} circuitInstance - instance dari CircuitCanvas
   * @returns {Object} hasil simulasi { success, nodeVoltages, elementResults, message }
   */
  static solveCircuit(circuitInstance) {
    return this.solve(circuitInstance);
  }

  static solve(circuitInstance) {
    if (!circuitInstance) return { success: false, message: 'Tidak ada rangkaian.' };

    const elements = circuitInstance.elements || [];
    const wires = circuitInstance.wires || [];

    if (elements.length === 0) {
      return { success: false, message: 'Rangkaian kosong.' };
    }

    // 1. Ekstraksi semua terminal dari komponen
    const terminals = [];
    const terminalMap = new Map(); // key: elementId_termName -> terminal object

    for (const el of elements) {
      if (['text', 'image', 'current_arrow', 'mesh_loop', 'polarity'].includes(el.type)) continue;
      const terms = circuitInstance.getTerminals(el);
      for (const t of terms) {
        terminals.push(t);
        terminalMap.set(t.id, t);
      }
    }

    if (terminals.length === 0) {
      return { success: false, message: 'Tidak ada komponen listrik terpasang.' };
    }

    // 2. Union-Find (Disjoint Set) untuk mengelompokkan simpul listrik
    const parent = new Map();
    const find = (id) => {
      if (!parent.has(id)) parent.set(id, id);
      if (parent.get(id) !== id) {
        parent.set(id, find(parent.get(id)));
      }
      return parent.get(id);
    };

    const union = (id1, id2) => {
      const root1 = find(id1);
      const root2 = find(id2);
      if (root1 !== root2) {
        parent.set(root1, root2);
      }
    };

    // Gabungkan terminal yang posisinya berdekatan (<= 6px)
    for (let i = 0; i < terminals.length; i++) {
      for (let j = i + 1; j < terminals.length; j++) {
        const t1 = terminals[i];
        const t2 = terminals[j];
        if (Math.hypot(t1.x - t2.x, t1.y - t2.y) <= 6) {
          union(t1.id, t2.id);
        }
      }
    }

    // Gabungkan kawat dan terminal (termasuk junction wire-to-wire dan draw.io binding)
    for (let idx = 0; idx < wires.length; idx++) {
      const w = wires[idx];
      const p1Id = `wire_${idx}_p1`;
      const p2Id = `wire_${idx}_p2`;
      union(p1Id, p2Id); // kedua ujung kawat adalah 1 simpul konduktor

      // Binding eksplisit ke terminal port
      if (w.startBinding && w.startBinding.elementId) {
        const targetEl = elements.find(e => e.id === w.startBinding.elementId);
        if (targetEl) {
          const terms = circuitInstance.getTerminals(targetEl);
          const tIndex = w.startBinding.terminalIndex || 0;
          if (terms[tIndex]) union(p1Id, terms[tIndex].id);
        }
      }
      if (w.endBinding && w.endBinding.elementId) {
        const targetEl = elements.find(e => e.id === w.endBinding.elementId);
        if (targetEl) {
          const terms = circuitInstance.getTerminals(targetEl);
          const tIndex = w.endBinding.terminalIndex || 0;
          if (terms[tIndex]) union(p2Id, terms[tIndex].id);
        }
      }

      // Hubungkan ujung kawat ke terminal terdekat jika <= 16px
      for (const t of terminals) {
        if (Math.hypot(t.x - w.x1, t.y - w.y1) <= 16) union(p1Id, t.id);
        if (Math.hypot(t.x - w.x2, t.y - w.y2) <= 16) union(p2Id, t.id);
      }

      // Hubungkan percabangan kawat dengan kawat lain (ujung-ke-ujung <= 12px atau T-junction <= 8px)
      for (let j = idx + 1; j < wires.length; j++) {
        const w2 = wires[j];
        const w2_p1 = `wire_${j}_p1`;
        const w2_p2 = `wire_${j}_p2`;

        if (Math.hypot(w.x1 - w2.x1, w.y1 - w2.y1) <= 12) union(p1Id, w2_p1);
        if (Math.hypot(w.x1 - w2.x2, w.y1 - w2.y2) <= 12) union(p1Id, w2_p2);
        if (Math.hypot(w.x2 - w2.x1, w.y2 - w2.y1) <= 12) union(p2Id, w2_p1);
        if (Math.hypot(w.x2 - w2.x2, w.y2 - w2.y2) <= 12) union(p2Id, w2_p2);

        // Deteksi T-junction (ujung kawat menempel di tengah badan kawat lurus lain)
        if (!w2.curved) {
          if (this.distToSeg({ x: w.x1, y: w.y1 }, { x: w2.x1, y: w2.y1 }, { x: w2.x2, y: w2.y2 }) <= 4) union(p1Id, w2_p1);
          if (this.distToSeg({ x: w.x2, y: w.y2 }, { x: w2.x1, y: w2.y1 }, { x: w2.x2, y: w2.y2 }) <= 4) union(p2Id, w2_p1);
        }
        if (!w.curved) {
          if (this.distToSeg({ x: w2.x1, y: w2.y1 }, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }) <= 4) union(w2_p1, p1Id);
          if (this.distToSeg({ x: w2.x2, y: w2.y2 }, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }) <= 4) union(w2_p2, p1Id);
        }
      }
    }

    // Buat pemetaan root ID -> nomor simpul terurut (0, 1, 2, ...)
    const rootToNodeIndex = new Map();
    let nodeCount = 0;

    // Gabungkan semua terminal ground menjadi satu simpul acuan (0 V)
    let groundRoot = null;
    for (const el of elements) {
      if (el.type === 'ground') {
        const terms = circuitInstance.getTerminals(el);
        if (terms.length > 0) {
          if (!groundRoot) {
            groundRoot = find(terms[0].id);
          } else {
            union(groundRoot, terms[0].id);
          }
        }
      }
    }
    if (groundRoot) groundRoot = find(groundRoot);

    // Jika ada ground, pastikan ia mendapatkan index 0
    if (groundRoot) {
      rootToNodeIndex.set(groundRoot, 0);
      nodeCount = 1;
    }

    for (const t of terminals) {
      const r = find(t.id);
      if (!rootToNodeIndex.has(r)) {
        rootToNodeIndex.set(r, nodeCount++);
      }
    }

    // Fungsi helper untuk mendapatkan nomor simpul terminal
    const getNodeOfTerminal = (termId) => {
      const r = find(termId);
      return rootToNodeIndex.get(r);
    };

    // 3. Susun Sistem Persamaan MNA: A * x = z
    // Non-reference nodes: 1 s.d nodeCount - 1 (jika ada ground), atau 1 s.d nodeCount - 1 (simpul 0 sbg acuan)
    const numNodes = nodeCount;
    const hasISource = elements.some(e => e.type === 'isource_dc');
    if (numNodes <= 1 && !hasISource) {
      return { success: false, message: 'Rangkaian belum tersambung lengkap.' };
    }

    // Kasus khusus: Sumber arus (isource_dc) terhubung singkat (semua simpul menjadi 1 simpul)
    // Secara teori rangkaian, sumber arus yang di-short tetap mengalirkan arus penuh pada jalur kawat hubung singkatnya (V = 0 V, I_resistor = 0 A).
    if (numNodes <= 1 && hasISource) {
      const elementsResult = new Map();
      for (const el of elements) {
        if (['text', 'image', 'current_arrow', 'mesh_loop', 'polarity'].includes(el.type)) continue;
        elementsResult.set(el.id, { v1: 0, v2: 0, vDrop: 0, current: 0 });
        if (['dc_voltmeter', 'ac_voltmeter'].includes(el.type)) {
          el.displayReading = this.formatMeasurement(0, el.type === 'ac_voltmeter' ? 'V~' : 'V');
        } else if (['dc_ammeter', 'ac_ammeter'].includes(el.type)) {
          el.displayReading = this.formatMeasurement(0, el.type === 'ac_ammeter' ? 'A~' : 'A');
        } else if (el.type === 'wattmeter') {
          el.displayReading = this.formatMeasurement(0, 'W');
        } else if (el.type === 'multimeter') {
          const mode = el.meterMode || 'voltage_dc';
          const unitMap = { voltage_dc: 'V', voltage_ac: 'V~', current_dc: 'A', resistance: 'Ω' };
          el.displayReading = this.formatMeasurement(0, unitMap[mode] || 'V');
        }
      }
      this.solveWireCurrents(wires, elements, terminals, elementsResult, circuitInstance, true);
      return {
        success: true,
        solved: true,
        nodeVoltages: [0],
        elementsResult,
        elements: elementsResult,
        message: 'Simulasi berhasil dihitung (jalur hubung singkat sumber arus).'
      };
    }

    // Identifikasi sumber tegangan mandiri & komponen yang memaksakan beda potensial
    // (termasuk saklar tertutup dan amperemeter)
    const vSources = [];
    const elementsResult = new Map();

    for (const el of elements) {
      const terms = circuitInstance.getTerminals(el);

      if (el.type === 'vsource_dc' || el.type === 'vsource_ac') {
        if (terms.length >= 2) {
          const val = this.parseValue(el.value, 12);
          vSources.push({
            el,
            nodePos: getNodeOfTerminal(terms[0].id), // kaki (+) kiri
            nodeNeg: getNodeOfTerminal(terms[1].id), // kaki (-) kanan
            value: val
          });
        }
      } else if (el.type === 'switch') {
        const isClosed = el.closed || el.state === 'closed' || el.value === 'Closed';
        if (isClosed && terms.length >= 2) {
          // Saklar tertutup = beda potensial 0 V
          vSources.push({
            el,
            nodePos: getNodeOfTerminal(terms[0].id),
            nodeNeg: getNodeOfTerminal(terms[1].id),
            value: 0
          });
        }
      } else if (el.type === 'dc_ammeter' || el.type === 'ac_ammeter') {
        if (terms.length >= 2) {
          // Ammeter Proteus ideal = drop 0 V (seri)
          vSources.push({
            el,
            nodePos: getNodeOfTerminal(terms[0].id),
            nodeNeg: getNodeOfTerminal(terms[1].id),
            value: 0
          });
        }
      } else if (el.type === 'multimeter' && (el.meterMode || 'voltage_dc') === 'current_dc') {
        if (terms.length >= 2) {
          // Multimeter mode Amperemeter DC = drop 0 V (seri)
          vSources.push({
            el,
            nodePos: getNodeOfTerminal(terms[0].id),
            nodeNeg: getNodeOfTerminal(terms[1].id),
            value: 0
          });
        }
      } else if (el.type === 'wattmeter') {
        if (terms.length >= 2) {
          // Terminal 0 & 1 adalah sensor arus seri (0 V)
          vSources.push({
            el,
            nodePos: getNodeOfTerminal(terms[0].id),
            nodeNeg: getNodeOfTerminal(terms[1].id),
            value: 0
          });
        }
      } else if (el.type === 'vcvs') {
        // Sumber Tegangan Dependen
        if (terms.length >= 2) {
          const val = this.parseValue(el.value, 10);
          vSources.push({
            el,
            nodePos: getNodeOfTerminal(terms[0].id),
            nodeNeg: getNodeOfTerminal(terms[1].id),
            value: val
          });
        }
      } else if (el.type === 'opamp') {
        // Op-Amp Ideal: Output (terms[2]) ke ground acuan (0)
        if (terms.length >= 3) {
          vSources.push({
            el,
            isOpAmp: true,
            nodePos: getNodeOfTerminal(terms[2].id), // output
            nodeNeg: 0,
            nodeInverting: getNodeOfTerminal(terms[0].id),
            nodeNonInverting: getNodeOfTerminal(terms[1].id),
            value: 0
          });
        }
      }
    }

    // Jika tidak ada ground eksplisit dan ada sumber tegangan, jadikan kutub negatif sumber sbg acuan (0 V)
    // Di MNA standar, simpul acuan adalah simpul 0.
    const nonRefNodes = numNodes - 1; // simpul 1 s.d numNodes - 1
    const numVSources = vSources.length;
    const matrixSize = nonRefNodes + numVSources;

    if (matrixSize === 0) {
      return { success: false, message: 'Tidak ada komponen aktif dalam rangkaian.' };
    }

    // Buat matriks A dan vektor z
    const A = Array.from({ length: matrixSize }, () => new Array(matrixSize).fill(0));
    const z = new Array(matrixSize).fill(0);

    // Helper index: node n (1..numNodes-1) dipetakan ke baris n - 1
    const nIdx = (n) => n - 1;

    // Pasang konduktansi komponen pasif (Resistor, Kapasitor DC, Induktor DC, Voltmeter, dll.)
    for (const el of elements) {
      const terms = circuitInstance.getTerminals(el);
      if (terms.length < 2) continue;

      const n1 = getNodeOfTerminal(terms[0].id);
      const n2 = getNodeOfTerminal(terms[1].id);

      if (el.type === 'resistor') {
        const rVal = Math.max(1e-4, this.parseValue(el.value, 10));
        const g = 1.0 / rVal;
        this.addConductance(A, n1, n2, g);
      } else if (el.type === 'inductor') {
        // Induktor pada DC steady-state bertindak sebagai resistansi sangat kecil (hampir short)
        const g = 1.0 / 0.001;
        this.addConductance(A, n1, n2, g);
      } else if (el.type === 'capacitor') {
        // Kapasitor pada DC steady-state adalah open-circuit (kebocoran dielektrik sangat kecil)
        const g = 1e-12;
        this.addConductance(A, n1, n2, g);
      } else if (el.type === 'isource_dc') {
        // Sumber arus dari terminal 0 ke terminal 1 (sesuai arah panah simbol)
        const iVal = this.parseValue(el.value, 2);
        if (n1 !== 0) z[nIdx(n1)] -= iVal;
        if (n2 !== 0) z[nIdx(n2)] += iVal;
      } else if (el.type === 'dc_voltmeter' || el.type === 'ac_voltmeter') {
        const g = 1e-7; // 10 Megaohm (voltmeter paralel)
        this.addConductance(A, n1, n2, g);
      } else if (el.type === 'wattmeter') {
        if (terms.length >= 4) {
          const nv1 = getNodeOfTerminal(terms[2].id);
          const nv2 = getNodeOfTerminal(terms[3].id);
          this.addConductance(A, nv1, nv2, 1e-7);
        }
      } else if (el.type === 'multimeter') {
        const mode = el.meterMode || 'voltage_dc';
        if (mode === 'voltage_dc' || mode === 'voltage_ac') {
          // Voltmeter ideal resistansi sangat tinggi (10 Megaohm)
          const g = 1e-7;
          this.addConductance(A, n1, n2, g);
        } else if (mode === 'resistance') {
          // Mode Ohmmeter: injeksi arus uji 1 mA untuk mengukur resistansi ekuivalen
          const g = 1e-8;
          this.addConductance(A, n1, n2, g);
          if (n1 !== 0) z[nIdx(n1)] += 1e-3;
          if (n2 !== 0) z[nIdx(n2)] -= 1e-3;
        }
      } else if (el.type === 'switch') {
        const isClosed = el.closed || el.state === 'closed' || el.value === 'Closed';
        if (!isClosed) {
          // Saklar terbuka: isolasi (kebocoran 10^-12)
          this.addConductance(A, n1, n2, 1e-12);
        }
      }
    }

    // Pasang baris MNA untuk Sumber Tegangan
    for (let k = 0; k < numVSources; k++) {
      const vs = vSources[k];
      const row = nonRefNodes + k;
      const nPos = vs.nodePos;
      const nNeg = vs.nodeNeg;

      if (vs.isOpAmp) {
        const nNonInv = vs.nodeNonInverting;
        const nInv = vs.nodeInverting;
        if (nNonInv !== 0) A[row][nIdx(nNonInv)] += 1;
        if (nInv !== 0) A[row][nIdx(nInv)] -= 1;
        if (nPos !== 0) A[nIdx(nPos)][row] += 1;
        z[row] = 0;
      } else {
        if (nPos !== 0) {
          A[nIdx(nPos)][row] += 1;
          A[row][nIdx(nPos)] += 1;
        }
        if (nNeg !== 0) {
          A[nIdx(nNeg)][row] -= 1;
          A[row][nIdx(nNeg)] -= 1;
        }
        z[row] = vs.value;
      }
    }

    // Tambahkan GMIN kecil (1e-12 S) ke ground pada setiap simpul non-acuan agar simpul mengambang (unconnected) tidak membuat matriks singular
    for (let i = 0; i < nonRefNodes; i++) {
      A[i][i] += 1e-12;
    }

    // 4. Selesaikan SPL A * x = z dengan Eliminasi Gauss (Partial Pivoting)
    const sol = this.solveLinearSystem(A, z);
    if (!sol) {
      return { success: false, message: 'Rangkaian singular atau ada loop tegangan bersilangan.' };
    }

    // Ekstrak tegangan tiap simpul
    const nodeVoltages = new Array(numNodes).fill(0);
    nodeVoltages[0] = 0; // Acuan 0 V
    for (let n = 1; n < numNodes; n++) {
      nodeVoltages[n] = sol[nIdx(n)];
    }

    // Ekstrak arus sumber tegangan
    for (let k = 0; k < numVSources; k++) {
      const vs = vSources[k];
      const current = sol[nonRefNodes + k];
      vs.current = current;
    }

    // 5. Hitung pembacaan untuk setiap komponen & instrumen Proteus
    for (const el of elements) {
      const terms = circuitInstance.getTerminals(el);
      if (terms.length >= 2) {
        const n1 = getNodeOfTerminal(terms[0].id);
        const n2 = getNodeOfTerminal(terms[1].id);
        const v1 = nodeVoltages[n1] || 0;
        const v2 = nodeVoltages[n2] || 0;
        const vDrop = v1 - v2;

        let branchCurrent = 0;
        if (el.type === 'resistor') {
          const rVal = Math.max(1e-4, this.parseValue(el.value, 10));
          branchCurrent = vDrop / rVal;
        } else if (el.type === 'inductor') {
          branchCurrent = vDrop / 0.001;
        } else if (el.type === 'vsource_dc' || el.type === 'vsource_ac' || el.type === 'vcvs') {
          const matched = vSources.find(v => v.el.id === el.id);
          branchCurrent = matched ? matched.current : 0;
        } else if (el.type === 'switch') {
          const isClosed = el.closed || el.state === 'closed' || el.value === 'Closed';
          if (isClosed) {
            const matched = vSources.find(v => v.el.id === el.id);
            branchCurrent = matched ? matched.current : 0;
          } else {
            branchCurrent = 0;
          }
        } else if (el.type === 'dc_voltmeter') {
          el.displayReading = this.formatMeasurement(vDrop, 'V');
          branchCurrent = vDrop * 1e-7;
        } else if (el.type === 'ac_voltmeter') {
          el.displayReading = this.formatMeasurement(Math.abs(vDrop), 'V~');
          branchCurrent = Math.abs(vDrop) * 1e-7;
        } else if (el.type === 'dc_ammeter') {
          const matched = vSources.find(v => v.el.id === el.id);
          branchCurrent = matched ? matched.current : 0;
          el.displayReading = this.formatMeasurement(branchCurrent, 'A');
        } else if (el.type === 'ac_ammeter') {
          const matched = vSources.find(v => v.el.id === el.id);
          branchCurrent = matched ? Math.abs(matched.current) : 0;
          el.displayReading = this.formatMeasurement(branchCurrent, 'A~');
        } else if (el.type === 'wattmeter') {
          const matched = vSources.find(v => v.el.id === el.id);
          const iMeas = matched ? Math.abs(matched.current) : 0;
          let vMeas = 0;
          if (terms.length >= 4) {
            const nv1 = nodeVoltages[getNodeOfTerminal(terms[2].id)] || 0;
            const nv2 = nodeVoltages[getNodeOfTerminal(terms[3].id)] || 0;
            vMeas = nv1 - nv2;
          }
          const pVal = Math.abs(vMeas * iMeas);
          el.displayReading = this.formatMeasurement(pVal, 'W');
          branchCurrent = iMeas;
        } else if (el.type === 'opamp') {
          const nOut = terms[2] ? getNodeOfTerminal(terms[2].id) : null;
          const vOut = nOut !== null ? (nodeVoltages[nOut] || 0) : 0;
          el.displayReading = this.formatMeasurement(vOut, 'V');
        } else if (el.type === 'multimeter') {
          const mode = el.meterMode || 'voltage_dc';
          if (mode === 'voltage_dc') {
            el.displayReading = this.formatMeasurement(vDrop, 'V');
          } else if (mode === 'voltage_ac') {
            el.displayReading = this.formatMeasurement(Math.abs(vDrop), 'V~');
          } else if (mode === 'current_dc') {
            const matched = vSources.find(v => v.el.id === el.id);
            const cur = matched ? matched.current : 0;
            branchCurrent = cur;
            el.displayReading = this.formatMeasurement(cur, 'A');
          } else if (mode === 'resistance') {
            const rVal = Math.abs(vDrop) / 1e-3;
            el.displayReading = (isFinite(rVal) && rVal < 1e8) ? this.formatMeasurement(rVal, 'Ω') : 'O.L';
          }
        }

        elementsResult.set(el.id, {
          v1,
          v2,
          vDrop,
          current: branchCurrent
        });
      }
    }

    // 6. Hitung besar dan arah arus pada setiap segmen kawat (Falstad Current Engine)
    this.solveWireCurrents(wires, elements, terminals, elementsResult, circuitInstance);

    return {
      success: true,
      solved: true,
      nodeVoltages,
      elementsResult,
      elements: elementsResult,
      message: 'Simulasi berhasil dihitung.'
    };
  }

  /**
   * Menghitung arus listrik yang mengalir di setiap segmen kawat menggunakan Hukum Kirchhoff (KCL).
   * Menentukan besar dan arah arus secara presisi untuk animasi partikel gaya Falstad.
   */
  static solveWireCurrents(wires, elements, terminals, elementsResult, circuitInstance, singleNodeShort = false) {
    if (!wires || wires.length === 0) return;

    // Reset arus pada semua kawat
    for (const w of wires) {
      w.current = 0;
    }

    // 1. Kumpulkan arus terminal yang diinjeksikan ke jaringan kawat
    // Map: terminalId -> injected current (A)
    const terminalInjection = new Map();
    for (const el of elements) {
      const elRes = elementsResult.get(el.id);
      const branchCur = elRes ? elRes.current : 0;
      const terms = circuitInstance.getTerminals(el);

      if (['resistor', 'switch', 'dc_ammeter', 'ac_ammeter'].includes(el.type)) {
        if (terms.length >= 2) {
          // branchCurrent mengalir dari terminal 0 ke terminal 1 di dalam komponen.
          // Jadi pada terminal 0: arus KELUAR dari kawat masuk ke komponen => injection = -branchCur
          // Pada terminal 1: arus KELUAR dari komponen masuk ke kawat => injection = +branchCur
          terminalInjection.set(terms[0].id, -branchCur);
          terminalInjection.set(terms[1].id, +branchCur);
        }
      } else if (el.type === 'vsource_dc' || el.type === 'vsource_ac') {
        if (terms.length >= 2) {
          // Baterai: kutub positif (terms[0]) memompakan arus keluar ke kawat
          const pumpCurrent = -branchCur;
          terminalInjection.set(terms[0].id, pumpCurrent);
          terminalInjection.set(terms[1].id, -pumpCurrent);
        }
      } else if (el.type === 'isource_dc') {
        if (terms.length >= 2) {
          const iVal = this.parseValue(el.value, 2);
          terminalInjection.set(terms[0].id, -iVal);
          terminalInjection.set(terms[1].id, iVal);
        }
      } else if (el.type === 'multimeter') {
        const mode = el.meterMode || 'voltage_dc';
        if (mode === 'current_dc' && terms.length >= 2) {
          terminalInjection.set(terms[0].id, -branchCur);
          terminalInjection.set(terms[1].id, +branchCur);
        }
      } else if (el.type === 'wattmeter') {
        if (terms.length >= 2) {
          terminalInjection.set(terms[0].id, -branchCur);
          terminalInjection.set(terms[1].id, +branchCur);
        }
      } else if (el.type === 'opamp') {
        if (terms.length >= 3) {
          terminalInjection.set(terms[2].id, branchCur);
        }
      }
    }

    // 2. Buat cluster titik sambung (junction vertices) untuk kawat
    const vertices = [];
    const getOrCreateVertex = (x, y) => {
      for (let i = 0; i < vertices.length; i++) {
        if (Math.hypot(vertices[i].x - x, vertices[i].y - y) <= 12) {
          return i;
        }
      }
      const newIdx = vertices.length;
      vertices.push({ id: newIdx, x, y, injectedCurrent: 0 });
      return newIdx;
    };

    const wireEdges = [];
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const v1 = getOrCreateVertex(w.x1, w.y1);
      const v2 = getOrCreateVertex(w.x2, w.y2);
      wireEdges.push({ wire: w, v1, v2 });
    }

    // Pada mode short-circuit 1 simpul, jadikan ammeter / saklar tertutup sebagai jembatan konduktor dalam graf kawat
    const meterEdges = [];
    if (singleNodeShort) {
      for (const el of elements) {
        const isClosedSwitch = el.type === 'switch' && (el.closed || el.state === 'closed' || el.value === 'Closed');
        const isAmmeter = ['dc_ammeter', 'ac_ammeter'].includes(el.type) || (el.type === 'multimeter' && (el.meterMode || 'voltage_dc') === 'current_dc');
        if (isClosedSwitch || isAmmeter) {
          const terms = circuitInstance.getTerminals(el);
          if (terms.length >= 2) {
            const v1 = getOrCreateVertex(terms[0].x, terms[0].y);
            const v2 = getOrCreateVertex(terms[1].x, terms[1].y);
            meterEdges.push({ el, v1, v2 });
          }
        }
      }
    }

    // Kaitkan terminal ke vertex kawat terdekat
    for (const t of terminals) {
      const inj = terminalInjection.get(t.id) || 0;
      if (Math.abs(inj) > 1e-9) {
        for (let i = 0; i < vertices.length; i++) {
          if (Math.hypot(vertices[i].x - t.x, vertices[i].y - t.y) <= 18) {
            vertices[i].injectedCurrent += inj;
            break;
          }
        }
      }
    }

    // 3. Kelompokkan graf kawat menjadi connected components
    const adj = Array.from({ length: vertices.length }, () => []);
    for (const edge of wireEdges) {
      adj[edge.v1].push({ neighbor: edge.v2, edge });
      adj[edge.v2].push({ neighbor: edge.v1, edge });
    }
    for (const mEdge of meterEdges) {
      adj[mEdge.v1].push({ neighbor: mEdge.v2, edge: mEdge });
      adj[mEdge.v2].push({ neighbor: mEdge.v1, edge: mEdge });
    }

    const visited = new Array(vertices.length).fill(false);
    for (let startV = 0; startV < vertices.length; startV++) {
      if (visited[startV]) continue;

      const compVertices = [];
      const queue = [startV];
      visited[startV] = true;

      while (queue.length > 0) {
        const u = queue.shift();
        compVertices.push(u);
        for (const item of adj[u]) {
          if (!visited[item.neighbor]) {
            visited[item.neighbor] = true;
            queue.push(item.neighbor);
          }
        }
      }

      if (compVertices.length <= 1) continue;

      let hasCurrent = false;
      for (const vIdx of compVertices) {
        if (Math.abs(vertices[vIdx].injectedCurrent) > 1e-6) {
          hasCurrent = true;
          break;
        }
      }
      if (!hasCurrent) continue;

      const M = compVertices.length;
      const vMap = new Map();
      compVertices.forEach((vIdx, i) => vMap.set(vIdx, i));

      const G = Array.from({ length: M }, () => new Array(M).fill(0));
      const I_vec = new Array(M).fill(0);

      for (let i = 0; i < M; i++) {
        const globalV = compVertices[i];
        I_vec[i] = vertices[globalV].injectedCurrent;
      }

      for (const edge of wireEdges) {
        if (vMap.has(edge.v1) && vMap.has(edge.v2)) {
          const i1 = vMap.get(edge.v1);
          const i2 = vMap.get(edge.v2);
          if (i1 !== i2) {
            const conductance = 1.0;
            G[i1][i1] += conductance;
            G[i2][i2] += conductance;
            G[i1][i2] -= conductance;
            G[i2][i1] -= conductance;
          }
        }
      }
      for (const mEdge of meterEdges) {
        if (vMap.has(mEdge.v1) && vMap.has(mEdge.v2)) {
          const i1 = vMap.get(mEdge.v1);
          const i2 = vMap.get(mEdge.v2);
          if (i1 !== i2) {
            const conductance = 1.0;
            G[i1][i1] += conductance;
            G[i2][i2] += conductance;
            G[i1][i2] -= conductance;
            G[i2][i1] -= conductance;
          }
        }
      }

      // Gunakan vertex 0 sebagai acuan dalam sub-graf ini
      const G_sub = Array.from({ length: M - 1 }, () => new Array(M - 1).fill(0));
      const I_sub = new Array(M - 1).fill(0);
      for (let i = 1; i < M; i++) {
        I_sub[i - 1] = I_vec[i];
        for (let j = 1; j < M; j++) {
          G_sub[i - 1][j - 1] = G[i][j];
        }
      }

      const phi_sub = this.solveLinearSystem(G_sub, I_sub);
      if (phi_sub) {
        const phi = [0, ...phi_sub];
        for (const edge of wireEdges) {
          if (vMap.has(edge.v1) && vMap.has(edge.v2)) {
            const i1 = vMap.get(edge.v1);
            const i2 = vMap.get(edge.v2);
            // I_w dari v1 ke v2
            const iWire = phi[i1] - phi[i2];
            edge.wire.current = iWire;
          }
        }
        for (const mEdge of meterEdges) {
          if (vMap.has(mEdge.v1) && vMap.has(mEdge.v2)) {
            const i1 = vMap.get(mEdge.v1);
            const i2 = vMap.get(mEdge.v2);
            const iMeter = phi[i1] - phi[i2];
            const el = mEdge.el;
            const prevRes = elementsResult.get(el.id) || { v1: 0, v2: 0, vDrop: 0, current: 0 };
            prevRes.current = iMeter;
            elementsResult.set(el.id, prevRes);
            if (el.type === 'dc_ammeter') {
              el.displayReading = this.formatMeasurement(iMeter, 'A');
            } else if (el.type === 'ac_ammeter') {
              el.displayReading = this.formatMeasurement(Math.abs(iMeter), 'A~');
            } else if (el.type === 'multimeter') {
              el.displayReading = this.formatMeasurement(iMeter, 'A');
            }
          }
        }
      }
    }
  }

  static distToSeg(p, v, w) {
    const l2 = (v.x - w.x) ** 2 + (v.y - w.y) ** 2;
    if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
    let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
  }

  static addConductance(A, n1, n2, g) {
    const idx1 = n1 - 1;
    const idx2 = n2 - 1;
    if (n1 !== 0) A[idx1][idx1] += g;
    if (n2 !== 0) A[idx2][idx2] += g;
    if (n1 !== 0 && n2 !== 0) {
      A[idx1][idx2] -= g;
      A[idx2][idx1] -= g;
    }
  }

  static solveLinearSystem(A, b) {
    const n = b.length;
    // Salin agar tidak merusak matriks asli
    const M = A.map((row, i) => [...row, b[i]]);

    // Eliminasi maju dengan partial pivoting
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      let maxVal = Math.abs(M[i][i]);
      for (let r = i + 1; r < n; r++) {
        if (Math.abs(M[r][i]) > maxVal) {
          maxVal = Math.abs(M[r][i]);
          maxRow = r;
        }
      }

      if (maxVal < 1e-12) {
        // Matriks singular
        continue;
      }

      if (maxRow !== i) {
        const tmp = M[i];
        M[i] = M[maxRow];
        M[maxRow] = tmp;
      }

      const pivot = M[i][i];
      for (let j = i; j <= n; j++) {
        M[i][j] /= pivot;
      }

      for (let r = 0; r < n; r++) {
        if (r !== i) {
          const factor = M[r][i];
          if (Math.abs(factor) > 1e-15) {
            for (let c = i; c <= n; c++) {
              M[r][c] -= factor * M[i][c];
            }
          }
        }
      }
    }

    const result = new Array(n);
    for (let i = 0; i < n; i++) {
      result[i] = M[i][n];
      if (isNaN(result[i]) || !isFinite(result[i])) result[i] = 0;
    }
    return result;
  }

  static formatMeasurement(num, unit = '') {
    if (!isFinite(num) || isNaN(num)) return 'O.L';
    const abs = Math.abs(num);

    let prefix = '';
    let scaled = num;

    if (abs < 1e-9) {
      return `0.00 ${unit}`.trim();
    } else if (abs >= 1e6) {
      scaled = num / 1e6;
      prefix = 'M';
    } else if (abs >= 1e3) {
      scaled = num / 1e3;
      prefix = 'k';
    } else if (abs < 1e-3) {
      scaled = num * 1e6;
      prefix = 'µ';
    } else if (abs < 1) {
      scaled = num * 1e3;
      prefix = 'm';
    }

    return `${scaled.toFixed(2)} ${prefix}${unit}`.trim();
  }
}

if (typeof window !== 'undefined') {
  window.CircuitSolver = CircuitSolver;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CircuitSolver;
}
