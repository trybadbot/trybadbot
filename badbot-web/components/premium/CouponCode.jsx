import strings from '@script/locale';
import axios from 'axios';
import { useEffect, useState } from 'react';

export default function CouponCode({ amount, couponDiscount, setCouponDiscount, subID, n }) {
    const [loading, setLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [availableCoupons, setAvailableCoupons] = useState([]);

    const initCouponDiscountState = {
        stripeCoupon: null,
        code: '',
    };

    // Fetch available Stripe coupons
    useEffect(() => {
        let isMounted = true;
        const abortController = new AbortController();

        const fetchCoupons = async () => {
            try {
                // Use /discounts/active endpoint which returns all active coupons
                // This works for both new and existing subscriptions
                const { data: response } = await axios.get('/discounts/active', {
                    signal: abortController.signal,
                });
                const coupons = response?.activeCoupons || [];

                // Only update state if component is still mounted
                if (isMounted && Array.isArray(coupons) && coupons.length > 0) {
                    setAvailableCoupons(coupons);
                }
            } catch (error) {
                // Ignore abort errors (component unmounted or request cancelled)
                if (error.name === 'AbortError' || error.name === 'CanceledError' || axios.isCancel?.(error)) {
                    return;
                }
                // Silently handle other errors - don't expose coupon information
                // Error is handled silently to prevent information leakage
            }
        };

        // Always fetch coupons
        fetchCoupons().catch(() => {
            isMounted = false;
        });

        // Cleanup function to prevent state updates after unmount
        return () => {
            isMounted = false;
            abortController.abort();
        };
    }, []);

    const checkCoupon = () => {
        // If coupon is already applied, remove it
        if (couponDiscount.stripeCoupon) {
            setCouponDiscount(initCouponDiscountState);
            setErrorMessage('');
            return;
        }

        if (!couponDiscount.code) {
            return setErrorMessage(strings.billing_no_coupon);
        }

        setLoading(true);
        setErrorMessage('');

        // Search for coupon by id, code, or stripeId (case-insensitive)
        // Sanitize input to prevent XSS and limit length
        const couponCode = couponDiscount.code.trim().slice(0, 100);

        // Validate input - only allow alphanumeric and common characters
        if (!/^[a-zA-Z0-9_-]+$/.test(couponCode)) {
            setErrorMessage(strings.billing_invalid_coupon);
            setLoading(false);
            return;
        }

        const foundCoupon = availableCoupons.find(
            (coupon) =>
                coupon.id?.toLowerCase() === couponCode.toLowerCase() ||
                coupon.code?.toLowerCase() === couponCode.toLowerCase() ||
                coupon.stripeId?.toLowerCase() === couponCode.toLowerCase(),
        );

        if (foundCoupon && foundCoupon.active !== false) {
            setCouponDiscount({
                stripeCoupon: foundCoupon,
                code: couponCode, // Use sanitized code
            });
            setErrorMessage('');
            setLoading(false);
        } else {
            // Don't reveal whether coupon exists or is inactive - same error message
            setErrorMessage(strings.billing_invalid_coupon);
            setLoading(false);
        }
    };

    return (
        <div className="mt-20">
            <label className="payment_m_title">{strings.billing_coupon_code}</label>
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    checkCoupon();
                }}
                className="d-flex mt-2 gap-2"
            >
                <input
                    id="coupon-code"
                    className="form-control"
                    placeholder={strings.billing_coupon_code}
                    type="text"
                    style={{ borderRadius: '4px' }}
                    disabled={!!couponDiscount.stripeCoupon}
                    value={couponDiscount.code}
                    onChange={(e) =>
                        setCouponDiscount({
                            ...couponDiscount,
                            code: e.target.value,
                        })
                    }
                />
                <button
                    disabled={loading || !couponDiscount.code}
                    style={{ borderRadius: '4px' }}
                    className={`btn btn-icon ${couponDiscount.stripeCoupon ? 'btn-danger' : 'btn-primary'}`}
                    onClick={checkCoupon}
                    type="button"
                >
                    {couponDiscount.stripeCoupon ? <i className="fa-solid fa-circle-minus"></i> : strings.apply}
                    {loading && <span className="spinner-border spinner-border-sm" />}
                </button>
            </form>
            {errorMessage && <div className="text-danger">{errorMessage}</div>}
        </div>
    );
}
