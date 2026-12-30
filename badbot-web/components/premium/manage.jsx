import Alert from '@component/alert';
import Loading from '@component/loader';
import { Context } from '@script/_context';
import axios from 'axios';
import { useRouter } from 'next/router';
import { useContext, useEffect, useRef, useState } from 'react';
import { SubscriptionsContext } from '../../scripts/context/subscription';
import strings from '../../scripts/locale';
import Billing from './billing';
import Subscriptions from './subscriptions';

export default function Manage() {
    const router = useRouter();
    const { guild, user, Toast, rtl, getSubscriptions } = useContext(Context);
    const switchRef = useRef();
    const [type, setType] = useState('subscriptions');
    const [subscriptions, setSubscriptions] = useState([]);
    const { setMethods, methods } = useContext(Context);
    const [paymentHistory, setPaymentHistory] = useState([]);
    const [stripeInvoice, setStripeInvoice] = useState([]);
    const [payPalInvoice, setPayPalInvoice] = useState([]);

    const [loading, setLoading] = useState(true);

    const stripeInvoicesPromise = () => axios.get(`/stripe/invoice`);
    const paypalInvoicesPromise = () => axios.get(`/paypal/invoice`);

    const getInitialData = async () => {
        if (!user) return;

        try {
            router.asPath.split('#')[1] === 'billing' ? setType('billing') : setType('subscriptions');

            const billingResponse = await Promise.allSettled([
                axios.get(`/stripe/payment`),
                axios.get(`/billing/history`),
                guild ? getSubscriptions() : axios.get('/billing/subscriptions'),
                stripeInvoicesPromise(),
                paypalInvoicesPromise(),
            ]);
            
            setMethods(billingResponse[0].value?.data ?? []);
            setPaymentHistory(billingResponse[1].value?.data ?? []);
            setStripeInvoice(billingResponse[3].value?.data ?? []);
            setPayPalInvoice(billingResponse[4].value?.data ?? []);
            setSubscriptions(
                guild
                    ? {
                          users: billingResponse[2].value?.users ?? [],
                          data: [
                              ...(billingResponse[2].value?.premium ?? []).map((sub) => ({
                                  ...sub,
                                  tier: 2,
                              })),
                              ...(billingResponse[2].value?.prime ?? []).map((sub) => ({
                                  ...sub,
                                  tier: 1,
                              })),
                          ],
                      }
                    : {
                          data: billingResponse[2].value?.data ?? [],
                      },
            );
            setLoading(false);
        } catch (error) {
            setLoading(false);
            Toast.fire({
                icon: 'error',
                title: 'something wrong',
            });
        }
    };

    useEffect(() => {
        getInitialData();
    }, [user]);

    const onMessage = (event) => {
        if (event.data === 'updatepremiums1778') {
            axios.get('/billing/subscriptions').then((r) => setSubscriptions({ data: r.data }));
        }
    };

    useEffect(() => {
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [onMessage]);

    const onChangeSwitch = (type) => {
        setType(type);
    };

    const updateStripeInvoices = () => {
        axios
            .get(`/stripe/invoice`)
            .then((response) => {
                setStripeInvoice(response.data);
            })
            .catch(() => {});
    };

    if (loading) return <Loading />;
    return (
        <>
            <div className="pricing-switcher-container center mb-25">
                <div className="fieldset">
                    <input
                        onClick={() => {
                            onChangeSwitch('subscriptions');
                        }}
                        type="radio"
                        name="duration-1"
                        value="subscriptions"
                        id="subscriptions-1"
                    />
                    <label className="manage" htmlFor="subscriptions-1">
                        {strings.subscriptions}
                    </label>
                    <input type="radio" name="duration-1" value="billing" id="billing-1" />
                    <label
                        onClick={() => {
                            onChangeSwitch('billing');
                        }}
                        htmlFor="billing-1"
                    >
                        {strings.billing}
                    </label>
                    <span
                        className={`switch ${type === 'billing' ? (rtl ? 'left' : 'right') : rtl ? 'right' : 'left'}`}
                        ref={switchRef}
                    ></span>
                </div>
            </div>
            <Alert open={true} type="info" children={strings.premium_invite_required} className="full-width mb-20" />
            {type === 'subscriptions' ? (
                <SubscriptionsContext.Provider value={{ showInviteButton: true }}>
                    <Subscriptions paymentHistory={paymentHistory} subscriptions={subscriptions} />
                </SubscriptionsContext.Provider>
            ) : (
                <Billing
                    paymentHistory={paymentHistory}
                    stripeInvoice={stripeInvoice}
                    paypalInvoice={payPalInvoice}
                    methods={methods}
                    setMethods={setMethods}
                    updateStripeInvoices={() => updateStripeInvoices()}
                />
            )}
        </>
    );
}
