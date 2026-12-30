import axios from 'axios';
import { useContext, useEffect, useState } from 'react';
import { Context } from '../../../../scripts/_context';
import Subscriptions from '../../../../components/premium/subscriptions';
import { SubscriptionsContext } from '../../../../scripts/context/subscription';
import { useSearchParams } from 'next/navigation';
import strings from '../../../../scripts/locale';
import Alert from '../../../../components/alert';
import Loading from '../../../../components/loader';

export default function Expired() {
    const searchParams = useSearchParams();
    const { guild, user, Toast, auth, getSubscriptions } = useContext(Context);
    const [showInviteButton, setShowInviteButton] = useState(false);
    const [subscriptions, setSubscriptions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [sentEmailTracking, setSentEmailTracking] = useState(false);

    useEffect(() => {
        if (loading || sentEmailTracking) return;

        const source = searchParams.get('source');

        if (!source || !user) {
            auth();
            return;
        }

        axios
            .post('customer/steps/link_clicked', { source })
            .catch(() => {})
            .finally(() => {
                setSentEmailTracking(true);
                setLoading(false);
            });

        return () => {
            setLoading(false);
        };
    }, [loading, user, searchParams, sentEmailTracking]);

    useEffect(() => {
        let ignore = false;
        const getInitialData = async () => {
            if (!user) {
                setTimeout(() => {
                    if (!ignore) auth();
                }, 2000);
                return;
            }

            try {
                const billingResponse = await (guild ? getSubscriptions() : axios.get('/billing/subscriptions'));

                setSubscriptions(
                    guild
                        ? {
                              users: billingResponse.data.users,
                              data: [
                                  ...billingResponse.data.premium.map((sub) => ({
                                      ...sub,
                                      tier: 2,
                                  })),
                                  ...billingResponse.data.prime.map((sub) => ({
                                      ...sub,
                                      tier: 1,
                                  })),
                              ],
                          }
                        : {
                              data: billingResponse.data,
                          },
                );
                setLoading(false);
            } catch (error) {
                Toast.fire({
                    icon: 'error',
                    title: 'something wrong',
                });
            }
        };

        void getInitialData();
        return () => {
            ignore = true;
        };
    }, []);

    if (loading) return <Loading />;

    return (
        <SubscriptionsContext.Provider value={{ showInviteButton }}>
            <div>
                <Alert
                    open={true}
                    type="warning"
                    children={strings.payment_method_update_info}
                    className="full-width mb-20"
                />
                <Subscriptions subscriptions={subscriptions} />
            </div>
        </SubscriptionsContext.Provider>
    );
}
