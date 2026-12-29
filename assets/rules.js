'use strict';
// Legacy rules only. All level inputs come from the active chapter.
(function () {
const keyOf = (p) => p.x + ',' + p.y;
    const copyPoint = (p) => ({ x: p.x, y: p.y });
    const copyBoard = (b) => ({
      ...b,
      walls: new Set(b.walls),
      goals: new Set(b.goals),
      zones: new Map(b.zones),
      rails: new Map(b.rails),
      controls: new Map(b.controls),
      player: copyPoint(b.player),
      boxes: b.boxes.map(copyPoint)
    });

    const copyState = (s) => ({
      reality: copyBoard(s.reality),
      mirror: copyBoard(s.mirror),
      ...(s.echo ? { echo: copyBoard(s.echo) } : {}),
      ...(s.fourth ? { fourth: copyBoard(s.fourth) } : {}),
      ...(s.reserve ? { reserve: copyBoard(s.reserve) } : {}),
      mapping: s.mapping,
      echoMapping: s.echoMapping,
      fourthMapping: s.fourthMapping,
      reserveMapping: s.reserveMapping,
      lenses: { ...s.lenses },
      rail: s.rail,
      network: s.network,
      mirrorSteps: s.mirrorSteps !== undefined ? s.mirrorSteps : 1
    });

    function parseBoard(lines) {
      const walls = new Set();
      const goals = new Set();
      const zones = new Map();
      const rails = new Map();
      const controls = new Map();
      const boxes = [];
      let player = undefined;

      const rows = lines.length;
      const cols = lines.reduce((max, line) => Math.max(max, line.length), 0);

      lines.forEach((line, y) => {
        for (let x = 0; x < cols; x++) {
          const cell = line[x] || ' ';
          const point = { x, y };
          const key = keyOf(point);

          if (cell === '#' || cell === '║' || cell === '!') walls.add(key);
          else if (cell === 'G') goals.add(key);
          else if (cell === 'B') boxes.push(point);
          else if (cell === '*') { boxes.push(point); goals.add(key); }
          else if (cell === '+' || cell === '@') { player = point; goals.add(key); }
          else if (cell === 'P' || cell === 'Q' || cell === 'D') player = point;

          if (/^[1-5]$/.test(cell)) zones.set(key, Number(cell));
          if (/^[a-e]$/.test(cell)) rails.set(key, cell.charCodeAt(0) - 96);
          if (cell === 'R' || cell === 'L' || cell === 'S' || cell === 'T' || cell === 'E') controls.set(key, cell);
        }
      });

      if (!player) {
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const k = x + ',' + y;
            if (!walls.has(k)) { player = { x, y }; break; }
          }
          if (player) break;
        }
      }
      if (!player) player = { x: 1, y: 1 };
      return { rows, cols, walls, goals, zones, rails, controls, player, boxes };
    }

    function initialState(level) {
      return {
        reality: parseBoard(level.reality),
        mirror: parseBoard(level.mirror),
        ...(level.echo ? { echo: parseBoard(level.echo) } : {}),
        ...(level.fourth ? { fourth: parseBoard(level.fourth) } : {}),
        ...(level.reserve ? { reserve: parseBoard(level.reserve) } : {}),
        mapping: level.mirrorMapping || 'vertical',
        echoMapping: level.echoMapping || 'slash',
        fourthMapping: level.fourthMapping || 'backslash',
        reserveMapping: level.reserveMapping || 'vertical',
        lenses: { 1: true, 2: true, 3: true, 4: true, 5: true, ...level.initialLenses },
        rail: level.initialRail || 1,
        network: level.initialNetwork || 0,
        mirrorSteps: level.mirrorSteps || 1
      };
    }

    const deltas = {
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 }
    };

    function mapDirection(dir, mapping) {
      if (mapping === 'vertical') {
        if (dir === 'left') return 'right';
        if (dir === 'right') return 'left';
        return dir;
      }
      if (mapping === 'slash') {
        const table = { up: 'right', right: 'down', down: 'left', left: 'up' };
        return table[dir];
      }
      if (mapping === 'backslash') {
        const table = { up: 'left', left: 'down', down: 'right', right: 'up' };
        return table[dir];
      }
      return dir;
    }

    function stepBoard(board, direction, rail) {
      const delta = deltas[direction];
      const next = { x: board.player.x + delta.x, y: board.player.y + delta.y };
      const boxIndex = board.boxes.findIndex((b) => keyOf(b) === keyOf(next));

      const blocked = (point, boxes = board.boxes) =>
        point.x < 0 || point.x >= board.cols || point.y < 0 || point.y >= board.rows ||
        board.walls.has(keyOf(point)) ||
        (rail !== undefined && board.rails.get(keyOf(point)) === rail) ||
        boxes.some((b) => keyOf(b) === keyOf(point));

      if (boxIndex === -1) {
        if (blocked(next)) return { board: copyBoard(board), moved: false, pushed: false };
        return { board: { ...copyBoard(board), player: next }, moved: true, pushed: false };
      }

      const beyond = { x: next.x + delta.x, y: next.y + delta.y };
      if (blocked(beyond)) return { board: copyBoard(board), moved: false, pushed: false };

      const boxes = board.boxes.map(copyPoint);
      boxes[boxIndex] = beyond;
      return { board: { ...copyBoard(board), player: next, boxes }, moved: true, pushed: true };
    }

    function repeatStep(board, direction, count, rail) {
      let next = board;
      let moved = false;
      let pushed = false;
      for (let s = 0; s < count; s++) {
        const res = stepBoard(next, direction, rail);
        next = res.board;
        moved = moved || res.moved;
        pushed = pushed || res.pushed;
        if (!res.moved) break;
      }
      return { board: next, moved, pushed };
    }

    function linked(state, level) {
      if (!level.localZones) return true;
      const lens = state.reality.zones.get(keyOf(state.reality.player));
      return lens !== undefined && state.lenses[lens] && (!level.railMirror || lens === state.rail);
    }

    function online(state, level, side) {
      if (!level.networkModes) return true;
      return level.networkModes[state.network]?.includes(side) ?? false;
    }

    function applyControls(state, level) {
      const boards = [
        ['reality', state.reality],
        ['mirror', state.mirror],
        ['echo', state.echo],
        ['fourth', state.fourth],
        ['reserve', state.reserve]
      ];
      const controls = boards
        .filter(([side, b]) => Boolean(b) && online(state, level, side))
        .map(([, b]) => b.controls.get(keyOf(b.player)))
        .filter(Boolean);

      let mapping = state.mapping;
      let echoMapping = state.echoMapping;
      const lenses = { ...state.lenses };
      let rail = state.rail;
      let network = state.network;
      let mirrorSteps = state.mirrorSteps !== undefined ? state.mirrorSteps : (level.mirrorSteps || 1);

      if (controls.includes('R') && (!level.rotateAtRails || level.rotateAtRails.includes(state.rail))) {
        mapping = mapping === 'vertical' ? 'slash' : 'vertical';
      }
      if (controls.includes('E') && level.echoRotate) {
        echoMapping = echoMapping === 'slash' ? 'backslash' : 'slash';
      }
      if (controls.includes('L')) {
        (level.lensToggle || [2]).forEach((lens) => { lenses[lens] = !lenses[lens]; });
      }
      if (controls.includes('S')) {
        mirrorSteps = mirrorSteps === 1 ? 2 : 1;
        if (level.stretchLenses) {
          level.stretchLenses.forEach((lens) => { lenses[lens] = !lenses[lens]; });
        }
      }
      if (level.railMirror && controls.includes('T')) {
        rail = rail === (level.railStops || 3) ? 1 : rail + 1;
      }
      if (controls.includes('E') && level.networkModes) {
        network = (network + 1) % level.networkModes.length;
      }

      return { ...state, mapping, echoMapping, lenses, rail, network, mirrorSteps };
    }

    function move(state, direction, level) {
      const rail = level.railMirror ? state.rail : undefined;
      const reality = online(state, level, 'reality')
        ? stepBoard(state.reality, direction, rail)
        : { board: copyBoard(state.reality), moved: false, pushed: false };

      const mirrorSteps = state.mirrorSteps !== undefined ? state.mirrorSteps : (level.mirrorSteps || 1);
      const mirrorActive = online(state, level, 'mirror') && linked(state, level);
      const mirror = mirrorActive
        ? repeatStep(state.mirror, mapDirection(direction, state.mapping), mirrorSteps, rail)
        : { board: copyBoard(state.mirror), moved: false, pushed: false };

      const echoActive = Boolean(state.echo) && online(state, level, 'echo');
      const echo = state.echo
        ? echoActive
          ? repeatStep(state.echo, mapDirection(direction, state.echoMapping), 1, rail)
          : { board: copyBoard(state.echo), moved: false, pushed: false }
        : undefined;

      const fourthActive = Boolean(state.fourth) && online(state, level, 'fourth');
      const fourth = state.fourth
        ? fourthActive
          ? repeatStep(state.fourth, mapDirection(direction, level.fourthMapping || 'backslash'), 1, rail)
          : { board: copyBoard(state.fourth), moved: false, pushed: false }
        : undefined;

      const reserveActive = Boolean(state.reserve) && online(state, level, 'reserve');
      const reserve = state.reserve
        ? reserveActive
          ? repeatStep(state.reserve, mapDirection(direction, level.reserveMapping || 'vertical'), 1, rail)
          : { board: copyBoard(state.reserve), moved: false, pushed: false }
        : undefined;

      const next = applyControls(
        {
          reality: reality.board,
          mirror: mirror.board,
          ...(echo ? { echo: echo.board } : {}),
          ...(fourth ? { fourth: fourth.board } : {}),
          ...(reserve ? { reserve: reserve.board } : {}),
          mapping: state.mapping,
          echoMapping: state.echoMapping,
          fourthMapping: state.fourthMapping,
          reserveMapping: state.reserveMapping,
          lenses: { ...state.lenses },
          rail: state.rail,
          network: state.network,
          mirrorSteps: state.mirrorSteps !== undefined ? state.mirrorSteps : (level.mirrorSteps || 1)
        },
        level
      );

      const describe = (name, active, res) => (!active ? name + ' 离线' : name + ' ' + (res.pushed ? '推箱' : res.moved ? '移动' : '停住'));
      const labels = [
        describe('现实', online(state, level, 'reality'), reality),
        describe('镜中', mirrorActive, mirror),
        echo ? describe('倒影', echoActive, echo) : '',
        fourth ? describe('第四屏', fourthActive, fourth) : '',
        reserve ? describe('备用屏', reserveActive, reserve) : '',
        level.railMirror && next.rail !== state.rail ? '镜面移至 ' + String.fromCharCode(64 + next.rail) + ' 区' : '',
        level.networkModes && next.network !== state.network ? '镜路切至 ' + (next.network + 1) : '',
        next.mirrorSteps !== state.mirrorSteps ? '哈哈镜切至 ' + next.mirrorSteps + ' 步' : ''
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        next,
        changed: reality.moved || mirror.moved || Boolean(echo?.moved) || Boolean(fourth?.moved) || Boolean(reserve?.moved) || next.mapping !== state.mapping || next.rail !== state.rail || next.network !== state.network || next.mirrorSteps !== state.mirrorSteps,
        frozen: {
          reality: !reality.moved,
          mirror: !mirror.moved,
          echo: echo ? !echo.moved : false,
          fourth: fourth ? !fourth.moved : false,
          reserve: reserve ? !reserve.moved : false
        },
        note: labels
      };
    }

    function isSolved(board) {
      return board.goals.size > 0 && [...board.goals].every((g) => board.boxes.some((b) => keyOf(b) === g));
    }

    function BoardView(props) {
      const board = props.board;
      const kind = props.kind;
      const frozen = props.frozen;
      const lenses = props.lenses;
      const rail = props.rail;

      const boxKeys = new Set(board.boxes.map(keyOf));
      const playerKey = keyOf(board.player);
      const name =
        kind === 'reality' ? '现实 P' : kind === 'mirror' ? '镜中 Q' : kind === 'echo' ? '倒影 R' : kind === 'fourth' ? '第四屏 S' : '备用屏 T';

      const cells = [];
      for (let y = 0; y < board.rows; y++) {
        for (let x = 0; x < board.cols; x++) {
          const point = { x, y };
          const key = keyOf(point);
          const wall = board.walls.has(key);
          const goal = board.goals.has(key);
          const zone = board.zones.get(key);
          const railSlot = board.rails.get(key);
          const activeMirror = rail !== undefined && railSlot === rail;
          const control = board.controls.get(key);
          const box = boxKeys.has(key);
          const player = playerKey === key;
          const controlGlyph = control === 'R' ? '↻' : control === 'L' ? '◈' : control === 'T' ? '⇄' : control === 'E' ? '⌁' : '↔';

          cells.push(
            React.createElement(
              'div',
              {
                className: [
                  'cell',
                  wall && 'wall',
                  activeMirror && 'moving-mirror',
                  goal && 'goal',
                  zone && ('lens-zone lens-' + zone),
                  zone && !lenses[zone] && 'lens-off'
                ].filter(Boolean).join(' '),
                key: key
              },
              zone ? React.createElement('span', { className: 'lens-mark' }, 'M' + zone) : null,
              railSlot && !activeMirror ? React.createElement('span', { className: 'rail-mark' }, String.fromCharCode(64 + railSlot)) : null,
              activeMirror ? React.createElement('span', { className: 'mirror-wall' }, '║') : null,
              control ? React.createElement('span', { className: 'control ' + control.toLowerCase() }, controlGlyph) : null,
              goal ? React.createElement('span', { className: 'goal-mark' }) : null,
              box ? React.createElement('span', { className: 'box' }) : null,
              player ? React.createElement('span', { className: 'pawn ' + kind }) : null
            )
          );
        }
      }

      return React.createElement(
        'section',
        { className: 'board-panel ' + kind, 'aria-label': name + '棋盘' },
        React.createElement(
          'div',
          { className: 'board-label' },
          React.createElement('span', null, name),
          React.createElement('small', null, frozen ? '本侧停住' : '可行动')
        ),
        React.createElement(
          'div',
          {
            className: 'board',
            style: {
              aspectRatio: board.cols + ' / ' + board.rows,
              gridTemplateColumns: 'repeat(' + board.cols + ', 1fr)',
              gridTemplateRows: 'repeat(' + board.rows + ', 1fr)'
            }
          },
          cells
        )
      );
    }
window.MirrorRules = {initialState, move, isSolved, copyState, Board:BoardView};
})();
