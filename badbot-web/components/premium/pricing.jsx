import { useContext, useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import strings from '../../scripts/locale';
import { Context } from '../../scripts/_context';
import Checkout from '@component/premium/checkout';
import axios from 'axios';
import { useRouter } from 'next/router';
import { useCouponsContext } from '../../scripts/context/coupons-context';
import { getDiscountedPrice } from '../../scripts/coupons';

export default function Pricing() {
    const router = useRouter();
    const { user, loading, auth, methods, setMethods, rtl, guild, Toast } = useContext(Context);
    const [type, setType] = useState('yearly');
    const [sub, setSub] = useState(undefined);
    const [openModal, setOpenModal] = useState(false);
    const [data, setData] = useState([]);
    const { activeCoupons, setActiveCoupons, setBillingCycle, billingCycle } = useCouponsContext();
    const [couponForBillingCycle, setCouponForBillingCycle] = useState(undefined);

    function handleSelectCouponForBillingCycle() {
        if (!activeCoupons.length) return;

        const planForBillingCycle = activeCoupons.find((coupon) => coupon.planBillingCycle === billingCycle);
        setCouponForBillingCycle(planForBillingCycle);
    }

    useEffect(() => {
        handleSelectCouponForBillingCycle();
    }, [billingCycle, activeCoupons]);

    const openCheckoutModal = ({ id, sub, product_name, product_description, metadata, unit_amount }) => {
        if (!activeCoupons) return;

        setOpenModal({
            item: id,
            billingFrequency: 1,
            operationType: 'new',
            paypal_plan_id: metadata.paypal_plan_id,
            name: sub ? strings.formatString(strings.upgrade_to, product_name) : product_name,
            id,
            description: product_description,
            price: unit_amount,
        });
    };

    useEffect(() => {
        setBillingCycle(type === 'yearly' ? 12 : 1);
        axios.get('/stripe/plans').then((res) => {
            const plans = res.data.plans;
            const Data = plans
                .map((plan) => ({
                    id: plan.id,
                    product_name: plan.product_name,
                    product_description: plan.product_description,
                    product_item: plan.product_item,
                    product_bullet_points: plan.product_bullet_points,
                    unit_amount: plan.unit_amount,
                    metadata: plan.metadata,
                    recurring: plan.recurring,
                }))
                .sort((a, b) => a.unit_amount - b.unit_amount);
            setData(Data);
        });

        axios.get('/discounts/active').then((res) => {
            setActiveCoupons(res.data.activeCoupons);
        });
    }, []);

    const switchRef = useRef();
    const onChangeSwitch = (type) => {
        strings.getLanguage() === 'ar'
            ? (switchRef.current.style.transform = type === 'yearly' ? 'translateX(0px)' : 'translateX(97px)')
            : (switchRef.current.style.transform = type === 'yearly' ? 'translateX(97px)' : 'translateX(0px)');
        setType(type);
        setBillingCycle(type === 'yearly' ? 12 : 1);
    };
    useEffect(() => {
        if (!user) return;
        axios.get(`/billing/payment_methods`).then((response) => {
            setMethods(response.data);
            console.log('METHODS', methods);
        });
    }, [user]);

    useEffect(() => {
        if (!router.query.upgrade) return;
        axios
            .get(`/billing/subscriptions/${router.query.upgrade}`)
            .then((res) => {
                setSub({
                    ...res.data,
                    period: res.data.period === 1 ? 'monthly' : 'yearly',
                });
                setType(res.data.period === 1 ? 'monthly' : 'yearly');
            })
            .catch((err) => {
                alert('bot not found');
            });
    }, [router.query.upgrade]);

    const switchTier = () => {
        axios
            .put('/billing/subscriptions', {
                period: type === 'monthly' ? 1 : 2,
                autoRenew: sub.autoRenew === undefined ? true : sub.autoRenew,
                tier: sub.tier || 1,
                id: sub.id || sub.n,
            })
            .then(() => {
                setSub({ ...sub, period: type });
                Toast.fire({
                    icon: 'success',
                    title: strings.success,
                });
            });
    };

    const PremiumPlans = ['prime', 'premium'];

    const featuredIDs = ['premium'];

    const filteredData = data.filter((subscription) => {
        const isFilteredPlan = PremiumPlans.includes(subscription.product_item);
        const interval = subscription.recurring ? subscription.recurring.interval : null;

        if (type === 'yearly' && interval === 'year') {
            return isFilteredPlan;
        } else if (type === 'monthly' && interval === 'month') {
            return isFilteredPlan;
        }
        return false;
    });

    return (
        <div className={`component-container${!user && !loading ? ' mt-95' : ' mt-30'}`}>
            <Head>
                <title>
                    {strings.Premium} - {strings.probot}
                </title>
            </Head>
            <div className="center mb-30">
                <h1 className="weight-700 pricing-title">{strings.premium_index_1}</h1>
                <p className="txt-grey pricing-description">{strings.premium_index_2}</p>
            </div>
            <div className="pricing-switcher-container center mb-25">
                <div className="fieldset">
                    <input
                        onClick={() => {
                            onChangeSwitch('monthly');
                        }}
                        type="radio"
                        name="duration-1"
                        value="monthly"
                        id="monthly-1"
                    />
                    <label htmlFor="monthly-1">{strings.monthly}</label>
                    <input type="radio" name="duration-1" value="yearly" id="yearly-1" />
                    <label
                        onClick={() => {
                            onChangeSwitch('yearly');
                        }}
                        htmlFor="yearly-1"
                    >
                        {strings.yearly}
                    </label>
                    <span
                        className={`switch ${type === 'yearly' ? (rtl ? 'left' : 'right') : rtl ? 'right' : 'left'}`}
                        ref={switchRef}
                    ></span>
                </div>
            </div>
            <div className="pricing-container">
                {filteredData.map((subscription, index) => {
                    const {
                        product_name,
                        recurring,
                        product_item,
                        product_bullet_points,
                        unit_amount,
                        metadata,
                        product_description,
                        id,
                    } = subscription;
                    return (
                        <div
                            className={`pricing-card${
                                featuredIDs.includes(product_item) ? ' pricing-card-featured' : ''
                            }`}
                            key={index}
                        >
                            <div className="pricing-card-header">
                                <span className="pricing-card-type capitalize-font">{product_name}</span>
                                {couponForBillingCycle ? (
                                    <div className={''}>
                                        <span className="pricing-card-price previous-price tw-mx-auto tw-w-fit tw-text-s2">
                                            ${(unit_amount / 100).toFixed(0)}
                                        </span>
                                        <span className="pricing-card-price">
                                            {getDiscountedPrice(couponForBillingCycle, unit_amount)}
                                        </span>
                                    </div>
                                ) : (
                                    <span className="pricing-card-price">{(unit_amount / 100).toFixed(0)}$</span>
                                )}
                                {id === true ? (
                                    <span className="pricing-card-best">{strings.prime_description_1}</span>
                                ) : unit_amount ? (
                                    <small className="mb-15">
                                        / {recurring.interval == 'year' ? strings.yearly : strings.monthly}
                                    </small>
                                ) : (
                                    ''
                                )}
                            </div>
                            <div>
                                <p>{product_description}</p>
                            </div>
                            <div className="pricing-card-features ml-25 mr-25">
                                <ul>
                                    {product_bullet_points?.map((point, index) => (
                                        <li key={index}>
                                            <i className="fas fa-check-circle"></i> {point}
                                        </li>
                                    ))}
                                    <li>
                                        <i className="fas fa-check-circle"></i>{' '}
                                        {strings.server_statistics || 'Server Statistics'}
                                    </li>
                                    <li>
                                        <i className="fas fa-check-circle"></i> {strings.twitch}{' '}
                                        {strings.notifications || 'Notifications'}
                                    </li>
                                    <li>
                                        <i className="fas fa-check-circle"></i> {strings.youtube}{' '}
                                        {strings.notifications || 'Notifications'}
                                    </li>
                                </ul>
                            </div>
                            <div className="pricing-card-footer">
                                {unit_amount ? (
                                    <div className={'tw-flex tw-w-full tw-flex-col'}>
                                        <a
                                            className={`${index === 0 && sub?.period === type && `disabled`}`}
                                            onClick={() =>
                                                index === 0 && sub
                                                    ? sub.period === type
                                                        ? () => {}
                                                        : switchTier()
                                                    : user
                                                    ? openCheckoutModal({
                                                          id,
                                                          product_name,
                                                          product_description,
                                                          metadata,
                                                          unit_amount,
                                                      })
                                                    : auth()
                                            }
                                        >
                                            {index === 0 && sub
                                                ? sub.period === type
                                                    ? strings.current_plan
                                                    : type === 'monthly'
                                                    ? strings.billing_switch_monthly
                                                    : strings.billing_switch_yearly
                                                : sub
                                                ? strings.upgrade
                                                : strings.subscribe}
                                        </a>
                                        {couponForBillingCycle ? (
                                            <small className={'tw-mx-auto tw-mt-2'}>
                                                {strings.discount_stripe_only ?? 'Discount not available on PayPal'}
                                            </small>
                                        ) : null}
                                    </div>
                                ) : (
                                    <a href="mailto:hi@probot.io">{strings.contact_us}</a>
                                )}
                            </div>
                        </div>
                    );
                })}
                {openModal && <Checkout open={openModal} setOpen={setOpenModal} sub={sub} />}
            </div>
        </div>
    );
}
