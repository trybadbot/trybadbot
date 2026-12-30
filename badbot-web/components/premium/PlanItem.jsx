import { Context } from '@script/_context';
import style from '@style/userPremium.module.css';
import { useContext, useState } from 'react';
import Checkout from './checkout';
import strings from '../../scripts/locale';
import Image from 'next/image';

export default function PlanItem({ item, planType }) {
    const { rtl, user, Toast } = useContext(Context);
    const [openModal, setOpenModal] = useState(false);

    const handleSubscribe = (event) => {
        event.preventDefault();
        setOpenModal({
            item: item.id,
            paypal_plan_id: item.metadata.paypal_plan_id,
            id: item.id,
            type: 'new',
            name: `Membership Tier ${item.product_name}`,
            price: item.unit_amount,
        });
    };

    const handleUpgrade = (event) => {
        event.preventDefault();
        {
            /* 
    setOpenModal({
      item: item.id,
      id: item.id,
      type: 'new',
      name: `Membership Tier ${item.product_name}`,
      price: item.unit_amount
    })
    */
        }
        return Toast.fire({
            icon: 'error',
            title: 'Upgrade is disabled',
        });
    };

    return (
        <>
            <div
                className={`${style.plan_item} ${rtl ? style.rtl : ''}`}
                special-background-image={item.specialPlan ? 'true' : 'false'}
            >
                <img
                    className={style.plan_item__banner}
                    src={`/images/icons/${item.product_name.split(' ')[0].toLowerCase()}.svg`}
                    alt={item.product_name}
                    style={{ width: '100%' }}
                />
                <div className="tw-flex tw-h-full tw-flex-col tw-justify-between">
                    <div className={style.plan_item__body}>
                        <h3>{item.product_name}</h3>
                        <div className={style.amount__wrapper}>
                            <span className={style.amount}>{(item.unit_amount / 100).toFixed(0)}$</span>
                            <span className={style.amount__period}>/{strings[planType]}</span>
                        </div>
                        <p className="tw-text-sm">{item.product_description}</p>
                    </div>

                    <div className={style.plan_item__actions}>
                        <button
                            className={`${style.membership__button} ${
                                item.name <= user.membership_tier ? ' tw-opacity-50 ' : ' '
                            }`}
                            onClick={user.membership_tier ? handleUpgrade : handleSubscribe}
                        >
                            {user.membership_tier ? strings.upgrade : strings.subscribe}
                        </button>
                    </div>
                </div>
            </div>
            {openModal && <Checkout open={openModal} setOpen={setOpenModal} sub={openModal} />}
        </>
    );
}
