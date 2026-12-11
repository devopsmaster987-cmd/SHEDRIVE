const config = require("../src/config/env");
const jazzcashService = require("../src/services/jazzcashService");

function useConfig(overrides = {}) {
  Object.assign(config.jazzcash, {
    enabled: true,
    merchantId: "MER123",
    password: "secret",
    integritySalt: "0F5DD14AE2",
    currency: "PKR",
    txnType: "MWALLET",
    baseUrl: "https://sandbox.jazzcash.com.pk",
    checkoutPath: "/ApplicationAPI/API/Payment/DoTransaction",
    returnUrl: "http://localhost:5000/api/payments/jazzcash/return",
    frontendReturnUrl: "http://localhost:5173/summary.html",
    expiryMinutes: 30,
    ...overrides,
  });
}

describe("jazzcash secure hash", () => {
  test("matches the official reference vector", () => {
    useConfig();
    const hash = jazzcashService.computeSecureHash({
      pp_MerchantID: "MER123",
      pp_OrderInfo: "A48cvE28",
      pp_Amount: "2995",
    });
    expect(hash).toBe("C7689CDA7474EB1ADCD343FD0C0B676BAD0BA66361CC46DB589BDB0DA4C1C867");
  });

  test("verifies a response signature and rejects tampering", () => {
    useConfig();
    const fields = {
      pp_Amount: "26000",
      pp_ResponseCode: "000",
      pp_TxnRefNo: "T202601011200001234",
    };
    const hash = jazzcashService.computeSecureHash(fields);

    expect(jazzcashService.verifyResponse({ ...fields, pp_SecureHash: hash })).toBe(true);
    expect(
      jazzcashService.verifyResponse({ ...fields, pp_Amount: "1", pp_SecureHash: hash })
    ).toBe(false);
  });
});

describe("jazzcash checkout", () => {
  test("builds a signed checkout with the fare in paisa", () => {
    useConfig();

    const checkout = jazzcashService.buildCheckout({
      ride: { _id: "ride-123456789" },
      payment: { amount: 260, reference: "T202601011200001234" },
    });

    expect(checkout.action).toBe(
      "https://sandbox.jazzcash.com.pk/ApplicationAPI/API/Payment/DoTransaction"
    );
    expect(checkout.fields.pp_Amount).toBe("26000");
    expect(checkout.fields.pp_TxnCurrency).toBe("PKR");
    expect(checkout.fields.pp_TxnRefNo).toBe("T202601011200001234");
    expect(checkout.fields.pp_SecureHash).toHaveLength(64);
    expect(jazzcashService.verifyResponse(checkout.fields)).toBe(true);
  });

  test("is only configured when every credential is present", () => {
    useConfig({ integritySalt: "" });
    expect(jazzcashService.isConfigured()).toBe(false);

    useConfig();
    expect(jazzcashService.isConfigured()).toBe(true);
  });
});
