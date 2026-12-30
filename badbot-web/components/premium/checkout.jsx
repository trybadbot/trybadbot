import strings from '@script/locale';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Modal from 'react-modal';
import { Context } from '@script/_context';
import axios from 'axios';
import Approved from './status_approved';
import Declined from './status_declined';
import CouponCode from './CouponCode';
import FollowPopup from './status_follow_popup';
import Loading from '../loader';
import moment from 'moment';
import { shop } from '@script/constants';
import { loadStripe } from '@stripe/stripe-js';
import { PayPalButtons, PayPalScriptProvider } from '@paypal/react-paypal-js';
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from '@stripe/react-stripe-js';
import { formatISO, isAfter, parseISO } from 'date-fns';
import { useCouponsContext } from '@script/context/coupons-context';
import { getDiscountedPrice } from '@script/coupons';

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLIC_KEY);

function Summary({ data, setOpen, sub, subID, n, stripeCoupon, oldSubEndDate }) {
    const router = useRouter();
    const { guild_id } = router.query;
    const [openType, setOpenType] = useState('saved');
    const [responsive, setResponsive] = useState(false);
    const [processing, processPayment] = useState(false);
    const [paymentdata, paymentData] = useState(false);
    const [CVV, setCVV] = useState('');
    const checkoutForm = useRef(null);
    const { user, methods, Toast, updateUser } = useContext(Context);
    const [couponDiscount, setCouponDiscount] = useState({
        stripeCoupon: null,
        code: '',
    });
    const [openedPopup, openPopup] = useState(false);
    const [clientSecret, setClientSecret] = useState(null);
    const [showPayPal, setShowPayPal] = useState(true);
    const [paypalInitialized, setPaypalInitialized] = useState(false); // State to track PayPal initialization
    const { activeCoupons, billingCycle } = useCouponsContext();
    const [couponForBillingCycle, setCouponForBillingCycle] = useState(undefined);

    const getCouponIdForCheckout = (stripeCoupon, planForBillingCycle, couponDiscount) => {
        if (stripeCoupon?.id) {
            return stripeCoupon.id;
        }

        if (planForBillingCycle?.stripeId) {
            return planForBillingCycle.stripeId;
        }

        if (couponDiscount.stripeCoupon?.id) {
            return couponDiscount.stripeCoupon.id;
        }

        if (couponDiscount.stripeCoupon?.stripeId) {
            return couponDiscount.stripeCoupon.stripeId;
        }

        return undefined;
    };

    /**
     * Applies coupon discount to a price.
     * Handles both percentage and fixed amount discounts.
     * Supports different coupon formats (percentOff/percent_off, amountOff/amount_off).
     *
     * @param {number} price - Price in cents to apply discount to
     * @param {Object} coupon - Coupon object with discount information
     * @returns {number} Discounted price in cents
     */
    const applyCouponDiscount = (price, coupon) => {
        if (!coupon) {
            return price;
        }

        // Handle percentage discount (supports both percentOff and percent_off formats)
        const percentOff = coupon.percentOff || coupon.percent_off;
        if (percentOff) {
            return price * (1 - percentOff / 100);
        }

        // Handle fixed amount discount (supports both amountOff and amount_off formats)
        const amountOff = coupon.amountOff || coupon.amount_off;
        if (amountOff) {
            // amountOff can be in dollars (amountOff) or cents (amount_off)
            // If amountOff exists, it's in dollars, convert to cents
            // If amount_off exists, it's already in cents
            const amountOffInCents = coupon.amountOff ? parseFloat(amountOff) * 100 : coupon.amount_off || 0;
            return Math.max(0, price - amountOffInCents);
        }

        return price;
    };

    const getCouponCodeForBilling = (couponDiscount) => {
        if (!couponDiscount.stripeCoupon) {
            return undefined;
        }

        // Priority: id -> stripeId -> code
        return (
            couponDiscount.stripeCoupon.id || couponDiscount.stripeCoupon.stripeId || couponDiscount.stripeCoupon.code
        );
    };

    useEffect(() => {
        const planForBillingCycle = activeCoupons?.find((coupon) => coupon.planBillingCycle === billingCycle);

        setCouponForBillingCycle(planForBillingCycle);

        let ignore = false;
        const fetchData = async () => {
            try {
                const { data: checkoutSession } = await axios.post('/stripe/session_handler/create-checkout-session', {
                    priceId: data.id,
                    subId: subID,
                    n: n,
                    couponId: getCouponIdForCheckout(stripeCoupon, planForBillingCycle, couponDiscount),
                    paymentMode: 2,
                });

                if (!ignore) {
                    setClientSecret(checkoutSession.clientSecret);
                }
            } catch (error) {
                Toast.fire({
                    icon: 'error',
                    title: strings.payment_error_occurred,
                });
            }
        };

        fetchData().catch((error) => {
            console.log({ error });
            Toast.fire({
                icon: 'error',
                title: strings.payment_error_occurred,
            });
        });
        return () => {
            ignore = true;
        };
    }, [couponDiscount.stripeCoupon, stripeCoupon, activeCoupons, billingCycle]);

    const options = { clientSecret };

    const getUpgradePrice = () => {
        try {
            let vat = 0;
            let price;
            if (sub.end) {
                price = parseFloat(
                    moment(sub.end).diff(moment(), 'days') > 90
                        ? (moment(sub.end).diff(moment(), 'days') * 0.083).toFixed(2)
                        : (moment(sub.end).diff(moment(), 'days') * 0.169).toFixed(2),
                );
            } else if (user.membership_tier) {
                const period = moment(user.membership_end).diff(moment(), 'days') > 90 ? '2' : '1';
                const oldPrice = shop.find((i) => i.id === user.membership_tier)?.price[period];
                const upgradePrice = shop.find((i) => i.id === data.item)?.price[period];
                if (!oldPrice || !upgradePrice)
                    return Toast.fire({
                        icon: 'error',
                        message: 'Upgrade price not found',
                    });

                price = parseFloat(
                    period === '2'
                        ? (
                              moment(user.membership_end).diff(moment(), 'days') *
                              (upgradePrice / 365 - oldPrice / 365)
                          ).toFixed(2)
                        : (
                              moment(user.membership_end).diff(moment(), 'days') *
                              (upgradePrice / 30 - oldPrice / 30)
                          ).toFixed(2),
                );
            }

            // Apply coupon discount if available
            // Convert price from dollars to cents, apply discount, then convert back to dollars
            const priceInCents = price * 100;
            const discountedPriceInCents = applyCouponDiscount(priceInCents, couponDiscount.stripeCoupon);
            const finalPrice = discountedPriceInCents / 100;
            return finalPrice < 1 ? 1 : finalPrice;
        } catch (error) {
            console.log({ error });
            Toast.fire({
                icon: 'error',
                message: strings.price_calculation_error,
            });
        }
    };

    // Calculate base price (data.price is already in cents)
    const basePrice = data.price;
    let price = data.period === 2 ? basePrice * 12 : basePrice;
    let total = data.period === 2 ? basePrice * 12 : basePrice;

    // Apply coupon discount if available
    if (couponDiscount.stripeCoupon) {
        price = applyCouponDiscount(price, couponDiscount.stripeCoupon);
        total = applyCouponDiscount(total, couponDiscount.stripeCoupon);
    }

    // Compute coupon code for billing checkout once to avoid repeated calculations
    // Recompute only when couponDiscount changes
    const couponCodeForBilling = useMemo(() => getCouponCodeForBilling(couponDiscount), [couponDiscount]);

    let vat = 0;

    useEffect(() => {
        if (openedPopup && !paymentdata.approved) paymentData({ approved: false, response_summary: null });
    }, [openedPopup]);

    const onPaymentMessage = (event) => {
        if (event.data?.type === 'checkout_payment') {
            paymentData(event.data);
        }
    };

    useEffect(() => {
        window.addEventListener('message', onPaymentMessage);
        return () => window.removeEventListener('message', onPaymentMessage);
    }, [onPaymentMessage]);

    const initialOptions = {
        clientId: process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID,
        vault: true,
        intent: 'subscription',
    };

    const createSubscription = (d, actions) => {
        const today = new Date();
        let subCreateOptions = { plan_id: data.paypal_plan_id };
        let customData = { subId: subID, n: n, user: user.id };

        if (oldSubEndDate && isAfter(parseISO(oldSubEndDate), today)) {
            const parsedDate = parseISO(oldSubEndDate);
            const formattedDate = formatISO(parsedDate, { format: 'extended' });
            customData = { ...customData, start_time: formattedDate };
            subCreateOptions = { ...subCreateOptions, start_time: formattedDate };
        }

        subCreateOptions = {
            ...subCreateOptions,
            custom_id: JSON.stringify(customData),
        };

        return actions.subscription.create(subCreateOptions);
    };

    const onApprove = (d) => {
        console.log(`You have successfully subscribed to ${d.subscriptionID}`);
        window.location.href = '/return';
    };

    useEffect(() => {
        if (!paymentdata) return;
        if (paymentdata.redirect && !paymentdata.iframe) {
            try {
                // popup
                let w = 1000;
                let h = 800;
                // Fixes dual-screen position                         Most browsers      Firefox
                let dualScreenLeft = window.screenLeft !== undefined ? window.screenLeft : window.screenX;
                let dualScreenTop = window.screenTop !== undefined ? window.screenTop : window.screenY;

                let width = window.innerWidth
                    ? window.innerWidth
                    : document.documentElement.clientWidth
                    ? document.documentElement.clientWidth
                    : window.screen.width;
                let height = window.innerHeight
                    ? window.innerHeight
                    : document.documentElement.clientHeight
                    ? document.documentElement.clientHeight
                    : window.screen.height;
                let left = width / 2 - w / 2 + dualScreenLeft;
                let top = height / 2 - h / 2 + dualScreenTop;

                let popup = window.open(
                    paymentdata.redirect,
                    '_blank',
                    'scrollbars=yes, width=' + w + ', height=' + h + ', top=' + top + ', left=' + left,
                );
                if (popup == null || typeof popup == 'undefined') {
                    window.location = paymentdata.redirect;
                    return;
                }
                // Puts focus on the
                if (window.focus) {
                    popup.focus();
                }

                // detect popup close
                let popupTick = setInterval(() => {
                    if (popup.closed) {
                        clearInterval(popupTick);
                        openPopup(true);
                    }
                }, 500);

                // end popup
            } catch (error) {
                console.log({ error });
                Toast.fire({
                    icon: 'error',
                    title: strings.payment_error_occurred,
                });
            }
        }
        if (paymentdata.approved) {
            updateUser();
            setTimeout(() => {
                if (guild_id) {
                    router.push(`/server/${guild_id}/premium/manage`);
                }
                if (
                    [
                        'price_1PO22b05HyPjonPIkQpNEnNF',
                        'price_1PO22b05HyPjonPI5YfDrk8N',
                        'price_1PO22205HyPjonPImn8tAntJ',
                        'price_1PO22205HyPjonPI3lxyITM7',
                        'price_1PO21W05HyPjonPIJohMmyMI',
                        'price_1PO21C05HyPjonPIYjsPmj7N',
                    ].includes(data.item)
                ) {
                    router.push(`/memberships/manage`);
                } else {
                    router.push(`/premium/manage`);
                }
                setOpen(false);
            }, 3000);
        }
    }, [paymentdata]);
    if (paymentdata)
        return (
            <div className="center">
                {paymentdata.approved ? (
                    <Approved />
                ) : paymentdata.redirect && paymentdata.iframe ? (
                    <div>
                        <iframe
                            src={paymentdata.redirect}
                            width="600px"
                            height="400px"
                            id="myId"
                            className="dsframe"
                            display="initial"
                            position="relative"
                            frameBorder="0"
                        />
                    </div>
                ) : paymentdata.redirect ? (
                    <FollowPopup />
                ) : (
                    <Declined payment={paymentdata} />
                )}
            </div>
        );

    if (processing)
        return (
            <div className="checkout-loading">
                <Loading />
            </div>
        );

    // Calculate final price display
    // Start with total (which may already have couponDiscount.stripeCoupon applied)
    let displayTotal = total;

    // Apply stripeCoupon prop discount if available
    if (stripeCoupon) {
        displayTotal = applyCouponDiscount(displayTotal, stripeCoupon);
    }

    // Apply couponForBillingCycle discount if available
    if (couponForBillingCycle) {
        displayTotal = applyCouponDiscount(displayTotal, couponForBillingCycle);
    }

    // Note: couponDiscount.stripeCoupon discount is already applied to total above
    let finalPrice = `$${(displayTotal / 100).toFixed(2)}`;

    return (
        <div className="d-flex flex-md-row pay__items flex-column bg-gray-4 justify-content-between w-100 gap-2">
            <div
                className={`${openType == 'add_cc' ? 'tw-w-full' : 'w-60'} min-h-30 pb-3 ${
                    responsive === true ? `responsive__hide` : ``
                } full-width__select pt-4`}
                style={{ paddingLeft: '1.4rem', paddingRight: '1rem' }}
            >
                <h6 className="checkout__title">{strings.premium_checkout}</h6>
                {couponForBillingCycle || couponDiscount.stripeCoupon?.id || couponDiscount.stripeCoupon?.stripeId ? (
                    <small className={'tw-mx-auto tw-mt-2'}>
                        {strings.discount_stripe_only ?? 'Discount not available on PayPal'}
                    </small>
                ) : null}
                <div>
                    <p className="mt-25 payment_m_title">{strings.payment_methods}</p>
                    <div className="form-group premium-type-radios-parent" style={{ marginTop: '-9px' }}>
                        {
                            // TODO - uncomment if wallet is back
                            /*data.item !== 5 && (
              <div
                className={
                  openType === 'balance' ? 'premium-radio-input__active' : ''
                }
                onClick={() => setOpenType('balance')}
              >
                <label className="container d-flex align-items-center">
                  <div className="d-flex align-items-center gap-2">
                    <i className="fa-solid fa-wallet"></i>
                    <span>
                      {strings.formatString(
                        strings.billing_account_balance,
                        user.balance
                      )}
                    </span>
                  </div>
                </label>
              </div>
            )*/
                        }
                        {/*![
              5,
              'probot-membership-diamond',
              'probot-membership-diamond-annual',
              'probot-membership-gold',
              'probot-membership-gold-annual',
              'probot-membership-silver',
              'probot-membership-silver-annual'
            ].includes(data.item) &&
              user.credits > 10000 && (
                <div
                  className={
                    openType === 'credits' ? 'premium-radio-input__active' : ''
                  }
                  onClick={() => setOpenType('credits')}
                >
                  <label className="container d-flex align-items-center">
                    <div className="d-flex align-items-center gap-2">
                      <i className="fa-solid fa-money-bill"></i>
                      <span>
                        {strings.billing_pay_credits} (
                        <i className="fa-solid fa-cedi-sign"></i>{' '}
                        {user.credits
                          .toFixed()
                          ?.replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1,')}
                        )
                      </span>
                    </div>
                  </label>
                </div>
              )*/}

                        <div
                            className={openType === 'add_cc' ? 'premium-radio-input__active' : ''}
                            onClick={() => {
                                setOpenType('add_cc');
                                setShowPayPal(false);
                            }}
                        >
                            <label className="container d-flex align-items-center">
                                <div className="d-flex align-items-center gap-2">
                                    {openType === 'add_cc' ? (
                                        <></>
                                    ) : (
                                        <>
                                            <i className="fas fa-credit-card"></i>
                                            <span>{strings.premium_new_cc}</span>
                                        </>
                                    )}
                                </div>
                            </label>

                            {openType === 'add_cc' && (
                                <div>
                                    <EmbeddedCheckoutProvider stripe={stripePromise} options={options}>
                                        <EmbeddedCheckout />
                                    </EmbeddedCheckoutProvider>
                                </div>
                            )}
                        </div>
                        {showPayPal && ( // Conditional rendering of PayPal button
                            <PayPalScriptProvider options={initialOptions}>
                                <PayPalButtons
                                    createSubscription={createSubscription}
                                    onApprove={onApprove}
                                    onInit={() => setPaypalInitialized(true)}
                                    style={{ layout: 'horizontal', label: 'checkout' }}
                                />
                            </PayPalScriptProvider>
                        )}
                        {/*
            {![
              'probot-membership-diamond',
              'probot-membership-diamond-annual',
              'probot-membership-gold',
              'probot-membership-gold-annual',
              'probot-membership-silver',
              'probot-membership-silver-annual'
            ].includes(data.item) && (
              <div
                className={
                  openType === 'paypal' ? 'premium-radio-input__active' : ''
                }
                onClick={() => setOpenType('paypal')}
              >
                <label className="container d-flex align-items-center">
                  <div className="d-flex align-items-center gap-2">
                    <i className="fa-brands fa-cc-paypal"></i>
                    <span>PayPal</span>
                  </div>
                </label>
              </div>
            )}
            */}
                        {Array.isArray(methods) &&
                            methods.map((method, i) => (
                                <div
                                    key={i}
                                    className={openType === method.value.token ? 'premium-radio-input__active' : ''}
                                    onClick={() => {
                                        setOpenType(method.value.token);
                                        setCVV('');
                                    }}
                                >
                                    <label className="container d-flex align-items-center">
                                        <div className="d-flex align-items-center gap-2">
                                            <span>
                                                {strings.formatString(strings.cc_ends_with, method.brand, method.last4)}
                                            </span>
                                        </div>
                                        <p>
                                            {strings.billing_card_expiry_date} {method.value.expirationMonth}/
                                            {method.value.expirationYear}
                                        </p>
                                    </label>
                                    {openType === method.value.token ? (
                                        <div className="mt-15 ms-3">
                                            {strings.billing_card_security_code}
                                            <input
                                                id="cvv"
                                                name="cvv"
                                                value={CVV}
                                                className="form-control cvv-check ms-3"
                                                placeholder="CVV"
                                                type="number"
                                                onChange={(e) => {
                                                    if (e.target.value.length <= 4) setCVV(e.target.value);
                                                }}
                                                maxLength={3}
                                            />
                                        </div>
                                    ) : (
                                        <></>
                                    )}
                                </div>
                            ))}
                    </div>
                </div>
                <div className="mt-10 buttons__checkout">
                    <button
                        className="btn btn-secondary pay-button"
                        disabled={openType == 'add_cc'}
                        onClick={() => setResponsive(true)}
                    >
                        {strings.continue}
                    </button>
                    <button className="btn pay-button btn_outline_checkout" onClick={() => setOpen(false)}>
                        {strings.back}
                    </button>
                </div>
            </div>
            <div
                className={`tw-h-max-content flex-column tw-flex ${responsive === false ? `responsive__hide` : ``}  ${
                    openType == 'add_cc' && 'tw-hidden'
                } justify-content-between review__container align-self-start w-40 full-width__select`}
            >
                <div>
                    <p className="mt-35 payment_m_title text-uppercase">{strings.review}</p>
                    <div className="review__component d-flex">
                        <div className="flex-1">
                            <h6 className="low_opacity_text">{strings.transactions_amount}</h6>
                            {openType !== 'credits' && <h6 className="low_opacity_text">{strings.vat}</h6>}
                            <h6 className="high_opacity_text" style={{ marginTop: '.9rem' }}>
                                {strings.total}
                            </h6>
                        </div>
                        <div>
                            {data.type === 'upgrade' ? (
                                <>
                                    <span className={'previous-price'}>
                                        {openType === 'credits' ? (
                                            <>
                                                <i className="fa-solid fa-cedi-sign"></i>{' '}
                                                {String(getUpgradePrice() * 200000).replace(
                                                    /(\d)(?=(\d{3})+(?!\d))/g,
                                                    '$1,',
                                                )}
                                            </>
                                        ) : (
                                            <>${getUpgradePrice()}</>
                                        )}
                                    </span>
                                </>
                            ) : (
                                <>
                                    <div className="d-flex flex-warp gap-2 align-items-baseline">
                                        <span
                                            className={
                                                couponDiscount.stripeCoupon
                                                    ? 'previous-price'
                                                    : 'checkout-price low_opacity_text'
                                            }
                                        >
                                            {openType === 'credits' ? (
                                                <>
                                                    <i className="fa-solid fa-cedi-sign"></i>{' '}
                                                    {String((basePrice / 100) * 200000).replace(
                                                        /(\d)(?=(\d{3})+(?!\d))/g,
                                                        '$1,',
                                                    )}
                                                </>
                                            ) : (
                                                `$${(basePrice / 100).toFixed(2)}`
                                            )}
                                        </span>
                                        {couponDiscount.stripeCoupon && (
                                            <div className="d-flex align-items-end">
                                                <span
                                                    style={{
                                                        fontSize: '1rem',
                                                        marginBottom: '0',
                                                        display: 'block',
                                                    }}
                                                >
                                                    {openType === 'credits' ? (
                                                        <div className="d-flex">
                                                            <i
                                                                className="fa-solid fa-cedi-sign"
                                                                style={{
                                                                    paddingTop: '0.5rem',
                                                                    marginInlineEnd: '5px',
                                                                }}
                                                            ></i>{' '}
                                                            <div>
                                                                {couponDiscount.stripeCoupon?.percentOff
                                                                    ? `-${couponDiscount.stripeCoupon.percentOff}%`
                                                                    : couponDiscount.stripeCoupon?.amountOff
                                                                    ? `-$${parseFloat(
                                                                          couponDiscount.stripeCoupon.amountOff,
                                                                      ).toFixed(2)}`
                                                                    : 'Coupon'}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            {couponDiscount.stripeCoupon?.percentOff
                                                                ? `-${couponDiscount.stripeCoupon.percentOff}%`
                                                                : couponDiscount.stripeCoupon?.amountOff
                                                                ? `-$${parseFloat(
                                                                      couponDiscount.stripeCoupon.amountOff,
                                                                  ).toFixed(2)}`
                                                                : 'Coupon'}
                                                        </>
                                                    )}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                            {data.type === 'upgrade' ? (
                                <>
                                    <span className={couponDiscount.stripeCoupon ? 'previous-price' : 'checkout-price'}>
                                        {openType === 'credits' ? (
                                            <>
                                                <i className="fa-solid fa-cedi-sign"></i>{' '}
                                                {String(getUpgradePrice() * 2000).replace(
                                                    /(\d)(?=(\d{3})+(?!\d))/g,
                                                    '$1,',
                                                )}
                                            </>
                                        ) : (
                                            <>${getUpgradePrice()}</>
                                        )}
                                    </span>
                                    {couponDiscount.stripeCoupon && (
                                        <>
                                            <span style={{ fontSize: '1rem', marginBottom: '0' }}>
                                                {openType === 'credits' ? (
                                                    <>
                                                        <i className="fa-solid fa-cedi-sign"></i>{' '}
                                                        {couponDiscount.stripeCoupon?.percentOff
                                                            ? `-${couponDiscount.stripeCoupon.percentOff}%`
                                                            : couponDiscount.stripeCoupon?.amountOff
                                                            ? `-$${parseFloat(
                                                                  couponDiscount.stripeCoupon.amountOff,
                                                              ).toFixed(2)}`
                                                            : 'Coupon'}
                                                    </>
                                                ) : (
                                                    <>
                                                        {couponDiscount.stripeCoupon?.percentOff
                                                            ? `-${couponDiscount.stripeCoupon.percentOff}%`
                                                            : couponDiscount.stripeCoupon?.amountOff
                                                            ? `-$${parseFloat(
                                                                  couponDiscount.stripeCoupon.amountOff,
                                                              ).toFixed(2)}`
                                                            : 'Coupon'}
                                                    </>
                                                )}
                                            </span>
                                        </>
                                    )}
                                </>
                            ) : (
                                <>
                                    {openType !== 'credits' && (
                                        <span
                                            className={
                                                couponDiscount.stripeCoupon
                                                    ? 'previous-price'
                                                    : 'checkout-price low_opacity_text'
                                            }
                                        >
                                            ${vat.toFixed(2) || '0.00'}
                                        </span>
                                    )}
                                    <div className="d-flex flex-warp gap-2 align-items-baseline">
                                        <span className="checkout-price high_opacity_text">
                                            {openType === 'credits' ? (
                                                <>
                                                    <i className="fa-solid fa-cedi-sign"></i>{' '}
                                                    {String((total / 100) * 2000).replace(
                                                        /(\d)(?=(\d{3})+(?!\d))/g,
                                                        '$1,',
                                                    )}
                                                </>
                                            ) : (
                                                finalPrice
                                            )}
                                        </span>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                    {data.item !== 5 && (
                        <CouponCode
                            couponDiscount={couponDiscount}
                            setCouponDiscount={setCouponDiscount}
                            amount={data.type === 'upgrade' ? getUpgradePrice() : price}
                            subID={subID}
                            n={n}
                        />
                    )}
                </div>
                <div className="full-width">
                    <button
                        id="pay-button"
                        className="btn btn-secondary pay-button"
                        disabled={openType === 'add_cc' || !paypalInitialized}
                        onClick={() => {
                            if (openType === 'add_cc') return;
                            if (['balance', 'credits'].includes(openType)) {
                                if (
                                    (openType === 'balance' &&
                                        user.balance < (data.type === 'upgrade' ? getUpgradePrice() : price)) ||
                                    (openType === 'credits' &&
                                        user.credits < (data.type === 'upgrade' ? getUpgradePrice() : price) * 2)
                                )
                                    return Toast.fire({
                                        icon: 'error',
                                        title: strings.premium_dont_have_balance,
                                    });
                                processPayment(true);
                                axios
                                    .post(`/billing/checkout`, {
                                        items: [data],
                                        coupon: couponCodeForBilling,
                                        event: { scheme: openType, token: openType },
                                    })
                                    .then((response) => {
                                        console.log(typeof response.data, response.data);
                                        paymentData(response.data);
                                        processPayment(false);
                                    })
                                    .catch((error) => {
                                        console.log({ error });
                                        Toast.fire({
                                            icon: 'error',
                                            title: strings.payment_error_occurred,
                                        });
                                        processPayment(false);
                                    });
                                return;
                            }
                            if (openType === 'paypal') {
                                processPayment(true);
                                axios
                                    .post(`/billing/checkout`, {
                                        items: [data],
                                        coupon: couponCodeForBilling,
                                        event: { scheme: 'paypal', token: 'paypal' },
                                    })
                                    .then((response) => {
                                        console.log(typeof response.data, response.data);
                                        paymentData(response.data);
                                        processPayment(false);
                                    })
                                    .catch((error) => {
                                        console.log({ error });
                                        Toast.fire({
                                            icon: 'error',
                                            title: strings.payment_error_occurred,
                                        });
                                        processPayment(false);
                                    });
                            }
                            {
                                /*  let method = methods.find((g) => g.value.token === openType)
                if (method?.type === 'CreditCard') {
                  if (!CVV)
                    return Toast.fire({
                      icon: 'error',
                      title: strings.billing_no_cvv
                    })
                  processPayment(method.id)
                  axios
                    .post(`/billing/checkout`, {
                      items: [data],
                      coupon: couponCodeForBilling
                    })
                    .then((response) => {
                      console.log(typeof response.data, response.data)
                      paymentData(response.data)
                      processPayment(false)
                    })
                    .catch((error) => {
                      console.log({ error })
                      Toast.fire({
                        icon: 'error',
                        title: strings.payment_error_occurred
                      })
                      processPayment(false)
                    })
                }*/
                            }
                        }}
                    >
                        {strings.premium_checkout}
                    </button>
                    <button
                        className="btn pay-button buttons__checkout btn_outline_checkout"
                        onClick={() => setResponsive(false)}
                    >
                        {strings.back}
                    </button>
                    <p className="privacy_checkout full-width">
                        {strings.formatString(
                            strings.billing_by_clicking,
                            strings.premium_checkout,
                            <a href="/terms-of-use">{strings.tos_title}</a>,
                            <a href="/refund-policy">{strings.rp_title}</a>,
                            <a href="/privacy-policy">{strings.pp_title}</a>,
                        )}
                    </p>
                </div>
            </div>
        </div>
    );
}

export default function Checkout({ open, setOpen, sub, stripeCoupon, subID, n, oldSubEndDate }) {
    const { rtl } = useContext(Context);

    return (
        <Modal
            isOpen={open}
            className={`smallModal modal__checkout postion-realtive bg-modal tw-w-[49%] bg-command${rtl ? 'rtl' : ''}`}
            overlayClassName={'ReactModal__Overlay make-scroll-modal pt-20 pb-20'}
            ariaHideApp={false}
            parentSelector={() => document.getElementById('main')}
        >
            <button
                className="btn btn_close_checkout"
                style={{
                    right: `${rtl ? '' : 0}`,
                    left: `${rtl ? 0 : ''}`,
                }}
                onClick={() => setOpen(false)}
            >
                <i className="fas fa-times"></i>
            </button>
            <Summary
                data={open}
                setOpen={setOpen}
                sub={sub}
                subID={subID}
                n={n}
                stripeCoupon={stripeCoupon}
                oldSubEndDate={oldSubEndDate}
            />
        </Modal>
    );
}
