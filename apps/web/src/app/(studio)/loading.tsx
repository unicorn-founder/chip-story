// src/app/(studio)/loading.tsx
//
// The Studio while a page streams in (Figma 245:1479): bones in the shape of
// the content area — page head, the hero card and its side card, a list, and a
// row of tiles. The sidebar and top bar belong to the layout and stay put.

import { Bone } from '@/components/ui/primitives';
import s from './loading.module.css';

export default function StudioLoading() {
    return (
        <div className={s.page} role="status" aria-label="Loading">
            <div className="stack gap-12">
                <Bone w={116} h={10} r={5} />
                <Bone w={290} h={26} r={8} />
                <Bone w={352} h={12} r={6} />
            </div>

            <div className={s.grid}>
                <div className={`card ${s.hero}`}>
                    <Bone w={46} h={46} r={10} />
                    <Bone w={230} h={20} r={8} />
                    <Bone w="68%" h={10} r={5} />
                    <Bone w="58%" h={10} r={5} />
                    <Bone w={306} h={30} r={10} />
                </div>
                <div className={`card ${s.side}`}>
                    <Bone w={122} h={10} r={5} />
                    <Bone w={152} h={14} r={6} />
                    <Bone w={184} h={24} r={8} />
                    <Bone w="100%" h={48} r={8} />
                    <Bone w="100%" h={22} r={8} />
                </div>

                <div className="stack gap-12">
                    <Bone w={122} h={12} r={6} />
                    <div className={`card ${s.list}`}>
                        {[0, 1, 2].map((i) => (
                            <div key={i} className={s.row}>
                                <Bone w={34} h={42} r={8} />
                                <div className="stack gap-8">
                                    <Bone w={154} h={10} r={5} />
                                    <Bone w={116} h={8} r={4} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
                <div className={`card ${s.side}`} style={{ alignSelf: 'end' }}>
                    <Bone w={76} h={10} r={5} />
                    <Bone w={138} h={18} r={6} />
                    <Bone w="100%" h={54} r={8} />
                    <Bone w="85%" h={10} r={5} />
                </div>
            </div>

            <div className="stack gap-12">
                <Bone w={106} h={12} r={6} />
                <div className={s.tiles}>
                    {[0, 1, 2, 3, 4].map((i) => <Bone key={i} w="100%" h={120} r={14} />)}
                </div>
            </div>
            <span className="sr-only">Loading…</span>
        </div>
    );
}
