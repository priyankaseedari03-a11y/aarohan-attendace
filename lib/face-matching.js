function descriptorDistance(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right) ||
        left.length !== 128 || right.length !== 128) {
        throw new TypeError("Face descriptors must each contain 128 values.");
    }
    let squaredDistance = 0;
    for (let index = 0; index < left.length; index += 1) {
        const difference = left[index] - right[index];
        squaredDistance += difference * difference;
    }
    return Math.sqrt(squaredDistance);
}

function matchDescriptor(query, gallery, threshold, ambiguityMargin = 0.04) {
    if (!Array.isArray(query) || query.length !== 128 ||
        query.some(value => !Number.isFinite(value))) {
        throw new TypeError("Query face descriptor must contain 128 finite values.");
    }
    if (!gallery.length) return { matched: false, reason: "no_enrollments" };

    const ranked = gallery.map(item => ({
        item,
        distance: descriptorDistance(query, item.descriptor)
    })).sort((left, right) => left.distance - right.distance);
    const best = ranked[0];
    const second = ranked[1];
    if (best.distance > threshold) return { matched: false, reason: "low_confidence" };
    if (second && second.distance - best.distance < ambiguityMargin) {
        return { matched: false, reason: "ambiguous" };
    }
    return { matched: true, item: best.item, distance: best.distance };
}

module.exports = { descriptorDistance, matchDescriptor };
