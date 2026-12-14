//! The client half of OPAQUE, with the same suite, key stretching and encodings as `@serenity-kit/opaque` 1.1.0
//! (MIT, https://github.com/serenity-kit/opaque), so that a record made on the web page opens here and the other way round.

use argon2::{Algorithm, Argon2, ParamsBuilder, Version};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as BASE64, Engine as _};
use generic_array::{ArrayLength, GenericArray};
use opaque_ke::ciphersuite::CipherSuite;
use opaque_ke::errors::InternalError;
use opaque_ke::ksf::Ksf;
use opaque_ke::rand::rngs::OsRng;
use opaque_ke::{
    ClientLogin, ClientLoginFinishParameters, ClientRegistration,
    ClientRegistrationFinishParameters, CredentialResponse, Identifiers, RegistrationResponse,
};
use serde::Deserialize;
use serde_json::{json, Value};

struct Suite;

impl CipherSuite for Suite {
    type OprfCs = opaque_ke::Ristretto255;
    type KeyExchange = opaque_ke::TripleDh<opaque_ke::Ristretto255, sha2::Sha512>;
    type Ksf = Stretch;
}

#[derive(Default)]
struct Stretch {
    argon: Argon2<'static>,
}

impl Ksf for Stretch {
    fn hash<L: ArrayLength<u8>>(
        &self,
        input: GenericArray<u8, L>,
    ) -> Result<GenericArray<u8, L>, InternalError> {
        let mut output = GenericArray::default();
        self.argon
            .hash_password_into(&input, &[0; argon2::RECOMMENDED_SALT_LEN], &mut output)
            .map_err(|_| InternalError::KsfError)?;
        Ok(output)
    }
}

/// The library's `memory-constrained` (RFC 9106): Argon2id, 3 iterations, 64 MiB, 4 lanes. The web page uses no other.
fn memory_constrained() -> Result<Stretch, String> {
    let mut builder = ParamsBuilder::default();
    builder.t_cost(3);
    builder.m_cost(1 << 16);
    builder.p_cost(4);
    let params = builder.build().map_err(|e| e.to_string())?;
    Ok(Stretch {
        argon: Argon2::new(Algorithm::Argon2id, Version::V0x13, params),
    })
}

#[derive(Deserialize, Default)]
struct Ids {
    client: Option<String>,
    server: Option<String>,
}

fn identifiers(ids: &Ids) -> Identifiers<'_> {
    Identifiers {
        client: ids.client.as_deref().map(str::as_bytes),
        server: ids.server.as_deref().map(str::as_bytes),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Args {
    password: String,
    #[serde(default)]
    registration_response: String,
    #[serde(default)]
    client_registration_state: String,
    #[serde(default)]
    login_response: String,
    #[serde(default)]
    client_login_state: String,
    #[serde(default)]
    identifiers: Ids,
    key_stretching: Option<String>,
}

fn decode(name: &str, value: &str) -> Result<Vec<u8>, String> {
    BASE64
        .decode(value)
        .map_err(|e| format!("base64 decoding failed at \"{name}\"; {e}"))
}

fn protocol<E: std::fmt::Debug>(context: &'static str) -> impl Fn(E) -> String {
    move |e| format!("opaque protocol error at \"{context}\"; {e:?}")
}

fn run(op: &str, args: &str) -> Result<Value, String> {
    let a: Args = serde_json::from_str(args).map_err(|e| e.to_string())?;
    if !matches!(a.key_stretching.as_deref(), None | Some("memory-constrained")) {
        return Err("unsupported keyStretching".into());
    }
    let mut rng = OsRng;
    match op {
        "startRegistration" => {
            let r = ClientRegistration::<Suite>::start(&mut rng, a.password.as_bytes())
                .map_err(protocol("start client registration"))?;
            Ok(json!({
                "clientRegistrationState": BASE64.encode(r.state.serialize()),
                "registrationRequest": BASE64.encode(r.message.serialize()),
            }))
        }
        "finishRegistration" => {
            let stretch = memory_constrained()?;
            let state = ClientRegistration::<Suite>::deserialize(&decode(
                "clientRegistrationState",
                &a.client_registration_state,
            )?)
            .map_err(protocol("deserialize clientRegistrationState"))?;
            let response = RegistrationResponse::deserialize(&decode(
                "registrationResponse",
                &a.registration_response,
            )?)
            .map_err(protocol("deserialize registrationResponse"))?;
            let r = state
                .finish(
                    &mut rng,
                    a.password.as_bytes(),
                    response,
                    ClientRegistrationFinishParameters::new(identifiers(&a.identifiers), Some(&stretch)),
                )
                .map_err(protocol("finish client registration"))?;
            Ok(json!({
                "registrationRecord": BASE64.encode(r.message.serialize()),
                "exportKey": BASE64.encode(r.export_key),
                "serverStaticPublicKey": BASE64.encode(r.server_s_pk.serialize()),
            }))
        }
        "startLogin" => {
            let r = ClientLogin::<Suite>::start(&mut rng, a.password.as_bytes())
                .map_err(protocol("start client login"))?;
            Ok(json!({
                "clientLoginState": BASE64.encode(r.state.serialize()),
                "startLoginRequest": BASE64.encode(r.message.serialize()),
            }))
        }
        "finishLogin" => {
            let stretch = memory_constrained()?;
            let state = ClientLogin::<Suite>::deserialize(&decode("clientLoginState", &a.client_login_state)?)
                .map_err(protocol("deserialize clientLoginState"))?;
            let response = CredentialResponse::deserialize(&decode("loginResponse", &a.login_response)?)
                .map_err(protocol("deserialize loginResponse"))?;
            let result = state.finish(
                &mut rng,
                a.password.as_bytes(),
                response,
                ClientLoginFinishParameters::new(None, identifiers(&a.identifiers), Some(&stretch)),
            );
            // A wrong password is not an error: the answer is empty, as in the web library.
            let Ok(r) = result else { return Ok(Value::Null) };
            Ok(json!({
                "finishLoginRequest": BASE64.encode(r.message.serialize()),
                "sessionKey": BASE64.encode(r.session_key),
                "exportKey": BASE64.encode(r.export_key),
                "serverStaticPublicKey": BASE64.encode(r.server_s_pk.serialize()),
            }))
        }
        _ => Err(format!("unknown operation {op}")),
    }
}

/// JSON in, JSON out: `{"ok": …}` or `{"error": "…"}`.
pub fn call(op: &str, args: &str) -> String {
    match run(op, args) {
        Ok(v) => json!({ "ok": v }),
        Err(e) => json!({ "error": e }),
    }
    .to_string()
}
