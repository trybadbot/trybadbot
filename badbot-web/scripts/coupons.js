export const getDiscountedPrice = (couponForBillingCycle, total) => {
    const { amountOff, percentOff } = couponForBillingCycle;

    if (amountOff) {
        // Parse amountOff from the string to a float and multiply by 100 to convert to cents
        const amountOffValue = parseFloat(amountOff) * 100;

        // Deduct amountOff from the total and convert back to dollars
        const discountedTotal = (total - amountOffValue) / 100;

        // Format discountedTotal to 2 decimal places and return it as a string
        return `$${discountedTotal.toFixed(2)}`;
    }

    // Calculate the discount in dollars by applying the percentage
    const discountedTotal = total * (1 - percentOff / 100);

    // Format discountedTotal to 2 decimal places and return it as a string
    return `$${(discountedTotal / 100).toFixed(2)}`;
};
