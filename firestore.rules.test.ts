import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, serverTimestamp, Timestamp } from 'firebase/firestore';
import fs from 'fs';

const PROJECT_ID = 'govphoto-security-test';

function validPayload(uid = 'user_1') {
  return {
    uid,
    displayName: 'Joy Kumbhakar',
    photoURL: 'https://lh3.googleusercontent.com/a/default-user',
    shopName: 'GovPhoto Pro Studio',
    dpi: 300,
    creditDate: '2026-12-06',
    credits: 10,
    deviceId: 'DEV-12345678-ABCDE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function runDirtyDozenSuite() {
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  const unauthedDb = testEnv.unauthenticatedContext().firestore();
  const unverifiedDb = testEnv.authenticatedContext('user_1', { email_verified: false }).firestore();
  const user1Db = testEnv.authenticatedContext('user_1', { email_verified: true }).firestore();
  const user2Db = testEnv.authenticatedContext('user_2', { email_verified: true }).firestore();

  // 1. Unauthenticated Write
  await assertFails(setDoc(doc(unauthedDb, 'users', 'user_1'), validPayload('user_1')));

  // 2. Unverified Email Spoof
  await assertFails(setDoc(doc(unverifiedDb, 'users', 'user_1'), validPayload('user_1')));

  // 3. Cross-User Identity Spoofing
  await assertFails(setDoc(doc(user1Db, 'users', 'user_2'), validPayload('user_2')));
  await assertFails(setDoc(doc(user1Db, 'users', 'user_1'), validPayload('user_2')));

  // 4. Shadow Field Injection (Create)
  await assertFails(
    setDoc(doc(user1Db, 'users', 'user_1'), {
      ...validPayload('user_1'),
      isAdmin: true,
    })
  );

  // Seed valid user_1 document for update tests
  await assertSucceeds(setDoc(doc(user1Db, 'users', 'user_1'), validPayload('user_1')));

  // 5. Shadow Field Injection (Update)
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      shopName: 'New Shop',
      role: 'superuser',
      updatedAt: serverTimestamp(),
    })
  );

  // 6. Credit Inflation Attack
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      credits: 9999,
      creditDate: '2026-12-06',
      deviceId: 'DEV-12345678-ABCDE',
      updatedAt: serverTimestamp(),
    })
  );

  // 7. Negative Credit Underflow
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      credits: -5,
      creditDate: '2026-12-06',
      deviceId: 'DEV-12345678-ABCDE',
      updatedAt: serverTimestamp(),
    })
  );

  // 8. Resource Poisoning (Denial of Wallet)
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      displayName: 'Joy Kumbhakar',
      photoURL: '',
      shopName: 'X'.repeat(1000),
      dpi: 300,
      updatedAt: serverTimestamp(),
    })
  );

  // 9. Value Poisoning on Whitelisted Key
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      displayName: 'Joy Kumbhakar',
      photoURL: '',
      shopName: 'Studio',
      dpi: 1200,
      updatedAt: serverTimestamp(),
    })
  );

  // 10. Immortal Field Tampering
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      createdAt: Timestamp.fromMillis(100000),
      updatedAt: serverTimestamp(),
    })
  );

  // 11. Client Timestamp Forgery
  await assertFails(
    updateDoc(doc(user1Db, 'users', 'user_1'), {
      credits: 6,
      creditDate: '2026-12-06',
      deviceId: 'DEV-12345678-ABCDE',
      updatedAt: Timestamp.fromMillis(Date.now() - 60000),
    })
  );

  // 12. Cross-User Read & Collection Scraping
  await assertFails(getDoc(doc(user2Db, 'users', 'user_1')));
  await assertFails(getDocs(collection(user1Db, 'users')));

  await testEnv.cleanup();
}
