import type { Track } from '../api';
import { DISPLAY_LABEL, MODE_LABEL, type Display, type Mode, type Prefs } from '../prefs';

interface Props {
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  offset: number;
  setOffset: (n: number) => void;
  tracks?: Track[];
  picked?: string[];
  onPickTracks?: (ids: string[]) => void;
  onClose: () => void;
}

function Seg<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; label?: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

export function Settings({ prefs, setPrefs, offset, setOffset, tracks, picked = [], onPickTracks, onClose }: Props) {
  const modes = Object.entries(MODE_LABEL) as [Mode, string][];
  const pick = (slot: 0 | 1, id: string) => {
    const next = [...picked];
    next[slot] = id;
    onPickTracks?.(next.filter(Boolean));
  };
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><b>播放设置</b><button className="icon" onClick={onClose}>完成</button></div>

        <label>播放模式</label>
        <Seg value={prefs.mode} options={modes.map(([m, t]) => [m, t.replace('模式', '')])} onChange={(mode) => setPrefs({ mode })} />

        {prefs.mode === 'loop' && (
          <>
            <label>每句循环次数</label>
            <Seg value={prefs.loopTimes} options={[[2, '2 次'], [3, '3 次'], [5, '5 次'], [10, '10 次'], [0, '无限']]} onChange={(loopTimes) => setPrefs({ loopTimes })} />
          </>
        )}
        {prefs.mode === 'shadow' && (
          <>
            <label>跟读停顿（句子时长的倍数）</label>
            <Seg value={prefs.shadowGap} options={[[1, '1.0'], [1.2, '1.2'], [1.5, '1.5'], [2, '2.0'], [3, '3.0']]} onChange={(shadowGap) => setPrefs({ shadowGap })} />
            <label>每句播放遍数</label>
            <Seg value={prefs.shadowRepeat} options={[[1, '1 遍'], [2, '2 遍'], [3, '3 遍']]} onChange={(shadowRepeat) => setPrefs({ shadowRepeat })} />
          </>
        )}
        {prefs.mode === 'ab' && <p className="muted small">点控制栏的 A↔B：第一次选当前句为起点，跳到另一句再点一次设为终点，第三次取消。</p>}

        <label>倍速 {prefs.rate.toFixed(1)}x</label>
        <input type="range" min={0.5} max={1.5} step={0.1} value={prefs.rate} onChange={(e) => setPrefs({ rate: Number(e.target.value) })} />

        <label>字幕显示</label>
        <Seg value={prefs.display} options={Object.entries(DISPLAY_LABEL) as [Display, string][]} onChange={(display) => setPrefs({ display })} />

        <label>句首句尾余量 {prefs.pad.toFixed(1)} 秒</label>
        <input type="range" min={0} max={0.8} step={0.1} value={prefs.pad} onChange={(e) => setPrefs({ pad: Number(e.target.value) })} />

        <label>字幕时间偏移 {offset > 0 ? '+' : ''}{offset.toFixed(1)} 秒</label>
        <div className="offset">
          <button onClick={() => setOffset(+(offset - 0.5).toFixed(1))}>−0.5</button>
          <button onClick={() => setOffset(+(offset - 0.1).toFixed(1))}>−0.1</button>
          <button onClick={() => setOffset(0)}>归零</button>
          <button onClick={() => setOffset(+(offset + 0.1).toFixed(1))}>+0.1</button>
          <button onClick={() => setOffset(+(offset + 0.5).toFixed(1))}>+0.5</button>
        </div>
        <p className="muted small">字幕比声音早出现就点 +，晚出现就点 −。只对这个视频生效。</p>

        {tracks && tracks.length > 0 && onPickTracks && (
          <>
            <label>字幕文件</label>
            <select value={picked[0] ?? ''} onChange={(e) => pick(0, e.target.value)}>
              {tracks.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <label>合并第二个字幕（例如中文翻译）</label>
            <select value={picked[1] ?? ''} onChange={(e) => pick(1, e.target.value)}>
              <option value="">不合并</option>
              {tracks.filter((t) => t.id !== picked[0]).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </>
        )}

        <p className="muted small keys">快捷键：空格 播放/暂停 · ←→ 上一句/下一句 · ↑↓ 倍速 · Enter 重播本句 · R 单句循环 · S 跟读 · A AB 循环 · H 字幕显示</p>
      </div>
    </div>
  );
}
