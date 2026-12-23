import numpy as np


def batched_nms(boxes, scores, labels, image_height, image_width,
                iou_threshold, score_threshold, max_per_class):
    clipped = boxes.astype(float)                       # astype makes a copy
    clipped[:, [0, 2]] = np.clip(clipped[:, [0, 2]], 0, image_width)
    clipped[:, [1, 3]] = np.clip(clipped[:, [1, 3]], 0, image_height)
    width = clipped[:, 2] - clipped[:, 0]
    height = clipped[:, 3] - clipped[:, 1]
    area = width * height
    good = np.flatnonzero((width > 0) & (height > 0) & (scores >= score_threshold))

    def by_score(indices):                              # the best first; on a tie, the smaller index
        return indices[np.lexsort((indices, -scores[indices]))]

    kept = []
    for c in np.unique(labels[good]):
        left = by_score(good[labels[good] == c])
        count = 0
        while len(left) and count < max_per_class:
            i, left = left[0], left[1:]
            kept.append(i)
            count += 1
            w = np.minimum(clipped[i, 2], clipped[left, 2]) - np.maximum(clipped[i, 0], clipped[left, 0])
            h = np.minimum(clipped[i, 3], clipped[left, 3]) - np.maximum(clipped[i, 1], clipped[left, 1])
            overlap = np.maximum(w, 0) * np.maximum(h, 0)
            iou = overlap / (area[i] + area[left] - overlap)
            left = left[iou <= iou_threshold]

    kept = by_score(np.array(kept, dtype=int))
    return kept, clipped[kept], scores[kept]
