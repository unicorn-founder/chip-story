import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

export async function isImageBlurry(uri: string): Promise<boolean> {
    const resized = await manipulateAsync(
        uri,
        [{ resize: { width: 200 } }],
        { format: SaveFormat.JPEG, base64: true }
    );

    if (!resized.base64) return false;

    const sizeInBytes = resized.base64.length * 0.75;
    const pixels = 200 * (200 * (resized.height / resized.width));
    const bytesPerPixel = sizeInBytes / pixels;

    return bytesPerPixel < 0.4;
}