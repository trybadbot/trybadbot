import React, { useState, useEffect, useContext, useCallback } from 'react';
import axios from 'axios';
import strings from '../../scripts/locale';
import { Context } from '../../scripts/_context';
import Select from 'react-select';
import { CHANNELS_STYLES } from '@script/constants';
import { COUNTRIES } from '@script/constants';
import Loading from '@component/loader';
import { PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';

// end checkout funtions
export default function CheckoutComForm({
    processing,
    paymentData,
    paymentdata,
    processPayment,
    checkoutForm,
    data,
    payText,
    saveCard,
    clientSecret,
    coupon,
}) {
    const stripe = useStripe();
    const elements = useElements();
    const { rtl, user, Toast } = useContext(Context);
    const [cardHolderName, setCardHolderName] = useState('');
    const [loading, setLoading] = useState(true);
    const [country, setCountry] = useState(COUNTRIES.find((country) => country.code === user.country.toLowerCase()));
    const [city, setCity] = useState('');
    const [postalCode, setPostalCode] = useState('');

    useEffect(() => {
        document.getElementById('pay-button')?.addEventListener('click', payOnClick);

        return () => document.getElementById('pay-button')?.removeEventListener('click', payOnClick);
    }, [cardHolderName, postalCode, city, country]);

    const payOnClick = async () => {
        if (cardHolderName.trim() !== '' && country && city.trim() !== '' && postalCode.trim() !== '') {
            if (saveCard) {
                try {
                    axios
                        .post(`/billing/payment_methods`, {
                            userId: user.id,
                            paymentMethodNonce: token,
                        })
                        .then((response) => {
                            paymentData(response.data);
                            processPayment(false);
                        });
                } catch (err) {
                    console.log(err);
                }
            } else {
                try {
                    axios
                        .post(`/billing/checkout`, {
                            items: [{ ...data, clientSecret }],
                            event: {
                                name: cardHolderName,
                                billingAddress: {
                                    zip: postalCode,
                                    city: city,
                                    country: country.code,
                                },
                            },
                            coupon,
                        })
                        .then((response) => {
                            paymentData(response.data);
                            processPayment(false);
                        });
                } catch (err) {
                    console.log(err);
                }
            }
        } else {
            Toast.fire({
                icon: 'error',
                title: 'Fill All Form Fields',
            });
        }
    };

    const [activate, setActivate] = useState(false);

    const setActivateHandler = (event) => {
        setActivate(true);
        setCardHolderName(event.target.value);
    };

    const countryFunction = (e) => {
        setCountry(COUNTRIES.find((country) => country.code === e.value));
    };

    return (
        <div>
            {!paymentdata && !processing && (
                <div>
                    <form id="payment-form" method="POST" onSubmit={(e) => e.preventDefault()} ref={checkoutForm}>
                        <label className="control-label" htmlFor="card-number">
                            {strings.billing_card_details}
                        </label>
                        <PaymentElement />
                        <div className="mt-20">
                            <label className="control-label" htmlFor="expiry-date">
                                {strings.billing_bill_to}
                            </label>
                            <div className="input__checkout">
                                <input
                                    className="card-name gfield"
                                    id="checkout-card-name"
                                    name="name"
                                    inputMode="text"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    spellCheck="false"
                                    aria-label="Name"
                                    placeholder={strings.billing_card_name}
                                    aria-placeholder="Name"
                                    aria-invalid="false"
                                    onClick={setActivateHandler}
                                    onChange={(event) => setActivateHandler(event)}
                                />
                                <span className="required_tag">*</span>
                            </div>

                            {activate === true ? (
                                <div className="billing__info">
                                    <div className="d-flex" style={{ marginTop: '0.6rem' }}>
                                        <div className="input__checkout d-flex align-items-center w-50">
                                            <div
                                                className="invalid__card bg-flag ms-3"
                                                style={{
                                                    backgroundImage: `url('https://flagcdn.com/w20/${country.code}.png')`,
                                                }}
                                            />
                                            <Select
                                                classNamePrefix="formselect countryselector"
                                                placeholder={strings.select_placeholder_select}
                                                styles={CHANNELS_STYLES}
                                                value={{
                                                    label: country.name,
                                                    value: country.code,
                                                }}
                                                options={COUNTRIES.map((c) => ({
                                                    label: c.name,
                                                    value: c.code,
                                                }))}
                                                onChange={(e) => countryFunction(e)}
                                                className="w-100 country__selector"
                                                menuPortalTarget={document.body}
                                                noOptionsMessage={() => strings.no_option}
                                            />
                                            <span className="required_tag" style={{ marginTop: '.4rem' }}>
                                                *
                                            </span>
                                        </div>
                                        <div className="input__checkout w-50 ms-3">
                                            <input
                                                className="card-name gfield"
                                                id="checkout-card-name"
                                                inputMode="text"
                                                autoComplete="off"
                                                autoCorrect="off"
                                                spellCheck="false"
                                                aria-label="Name"
                                                placeholder={strings.billing_postal_code}
                                                aria-placeholder="Name"
                                                aria-invalid="false"
                                                onChange={(event) => setPostalCode(event.target.value)}
                                            />
                                        </div>
                                    </div>
                                    <div className="input__checkout w-100" style={{ marginTop: '0.6rem' }}>
                                        <input
                                            className="card-name gfield"
                                            id="checkout-card-name"
                                            required={true}
                                            inputMode="text"
                                            autoComplete="off"
                                            autoCorrect="off"
                                            spellCheck="false"
                                            aria-label="Name"
                                            placeholder={strings.billing_city}
                                            aria-placeholder="Name"
                                            onChange={(event) => setCity(event.target.value)}
                                            aria-invalid="false"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <></>
                            )}
                        </div>
                        {payText && (
                            <button
                                disabled={!activate && true}
                                id="pay-button"
                                className="pay-button mt-4 btn btn-primary btn-icon active"
                            >
                                {payText}
                            </button>
                        )}
                    </form>
                </div>
            )}
        </div>
    );
}

// Hook
let cachedScripts = [];
function useScript(src, onCardTokenized) {
    // Keeping track of script loaded and error state
    const [state, setState] = useState({
        loaded: false,
        error: false,
    });

    useEffect(
        () => {
            // If cachedScripts array already includes src that means another instance ...
            // ... of this hook already loaded this script, so no need to load again.
            if (cachedScripts.includes(src)) {
                setState({
                    loaded: true,
                    error: false,
                });
            } else {
                cachedScripts.push(src);

                // Create script
                let script = document.createElement('script');
                script.src = src;
                script.async = true;

                // Script event listener callbacks for load and error
                const onScriptLoad = () => {
                    setState({
                        loaded: true,
                        error: false,
                    });
                };

                const onScriptError = () => {
                    // Remove from cachedScripts we can try loading again
                    const index = cachedScripts.indexOf(src);
                    if (index >= 0) cachedScripts.splice(index, 1);
                    script.remove();

                    setState({
                        loaded: true,
                        error: true,
                    });
                };

                script.addEventListener('load', onScriptLoad);
                script.addEventListener('error', onScriptError);

                // Add script to document body
                document.body.appendChild(script);

                // Remove event listeners on cleanup
                return () => {
                    script.removeEventListener('load', onScriptLoad);
                    script.removeEventListener('error', onScriptError);
                };
            }
        },
        [src], // Only re-run effect if script src changes
    );

    return [state.loaded, state.error];
}
