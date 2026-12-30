import { createContext, useContext, useState } from 'react';

const CouponsContext = createContext({
    setActiveCoupons: () => {},
    setBillingCycle: () => {},
    activeCoupons: undefined,
    billingCycle: 12,
});

export default function ActiveCouponsProvider({ children }) {
    const [activeCoupons, setActiveCoupons] = useState([]);
    const [billingCycle, setBillingCycle] = useState(1);

    return (
        <CouponsContext.Provider
            value={{
                activeCoupons,
                setActiveCoupons,
                billingCycle,
                setBillingCycle,
            }}
        >
            {children}
        </CouponsContext.Provider>
    );
}

export const useCouponsContext = () => useContext(CouponsContext);
