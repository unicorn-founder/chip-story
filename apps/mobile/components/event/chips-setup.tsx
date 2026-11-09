// components/event/chips-setup.tsx
//
// The body of New event — 3 chips (Figma 58:843), also used by the Set up
// chips modal: reusable sets from earlier events first, then "Or photograph
// them" with one row per chip and the dashed photograph button. CaptureCamera
// puts the chip-face camera (59:781) over a screen driving a ChipCapture.

import React from 'react';
import { View } from 'react-native';
import { Button } from '@/components/cs/controls';
import { SectionLabel } from '@/components/cs/layout';
import { chipComplete, chipLabel, type ChipCapture } from '@/components/event/chip-capture';
import { ChipFaceCamera } from '@/components/event/chip-camera';
import { ChipRow, ChipSetCard, PhotographButton } from '@/components/event/chip-row';
import type { ChipSet } from '@/components/event/chip-sets';
import { t } from '@/lib/i18n';

export function ChipsSetup({ capture, sets, appliedSet, onUseSet }: {
    capture: ChipCapture;
    sets: ChipSet[];
    appliedSet: string | null;
    onUseSet: (set: ChipSet) => void;
}) {
    const shownSets = sets.slice(0, 2);
    return (
        <View style={{ gap: 10 }}>
            {shownSets.map((set, i) => (
                <ChipSetCard key={set.key} set={set} featured={i === 0 && !appliedSet} applied={appliedSet === set.key} onUse={() => onUseSet(set)} />
            ))}
            {shownSets.length > 0 ? <SectionLabel label={t.events.chipsSetup.orPhotograph} style={{ marginTop: 10, marginBottom: 2 }} /> : null}
            {capture.chips.map((chip) => (
                <ChipRow
                    key={chip.id}
                    chip={chip}
                    onChange={(patch) => capture.update(chip.id, patch)}
                    onRemove={() => capture.remove(chip.id)}
                />
            ))}
            <PhotographButton
                label={capture.chips.length > 0 ? t.events.chipsSetup.photographNext : t.events.chipsSetup.photographFirst}
                onPress={() => void capture.openCamera()}
            />
            <Button label={t.events.shared.typeChipIn} icon="pencil" variant="ghost" onPress={capture.addManual} />
        </View>
    );
}

/** The chip-face camera for a ChipCapture, titled with the next chip's number and the chips done so far. */
export function CaptureCamera({ capture }: { capture: ChipCapture }) {
    const done = capture.chips.filter((c) => chipComplete(c) && c.colorName);
    return (
        <ChipFaceCamera
            cameraRef={capture.cameraRef}
            capturing={capture.capturing}
            onCapture={() => void capture.capture()}
            onDone={capture.closeCamera}
            title={t.events.chipsSetup.chipN(capture.chips.length + 1)}
            subtitle={done.length > 0 ? t.events.chipsSetup.done(done.slice(-3).map(chipLabel).join(' · ')) : t.events.chipsSetup.onePerPhoto}
            status={capture.status}
        />
    );
}
