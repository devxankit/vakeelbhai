/**
 * SAMPLE DATA for the UI-only phase (same as mobile-app/src/data/catalog.ts).
 * Names, photos (free Pexels stock), amounts and vehicle numbers are invented.
 * The backend phase replaces this with GET /api/meta and the admin settings.
 */
// Service icons: the client's 3D icon set (assets/service_icons_3d), the same as the app.
import catCriminal from '@/assets/images/cat3d-criminal.webp'
import catCivil from '@/assets/images/cat3d-civil.webp'
import catMatrimonial from '@/assets/images/cat3d-matrimonial.webp'
import catAccident from '@/assets/images/cat3d-accident.webp'
import catConsumer from '@/assets/images/cat3d-consumer.webp'
import catNotary from '@/assets/images/cat3d-notary.webp'
import catOther from '@/assets/images/cat3d-other.webp'
import catChallan from '@/assets/images/cat3d-challan.webp'
import advPriya from '@/assets/images/adv-priya.jpg'
import advRohan from '@/assets/images/adv-rohan.jpg'
import advImran from '@/assets/images/adv-imran.jpg'
import advHarpreet from '@/assets/images/adv-harpreet.jpg'
import clientAnanya from '@/assets/images/client-ananya.jpg'
import clientGurpreet from '@/assets/images/client-gurpreet.jpg'
import bannerGavel from '@/assets/images/banner-gavel.jpg'
import bannerConsult from '@/assets/images/banner-consult.jpg'
import bannerTraffic from '@/assets/images/banner-traffic.jpg'
import emblem from '@/assets/images/emblem-gold.png'
import wordmarkWhite from '@/assets/images/wordmark-white.png'
import wordmarkInk from '@/assets/images/wordmark-ink.png'
import heroAdvocate from '@/assets/images/hero-advocate.jpg'

export const IMG = { emblem, wordmarkWhite, wordmarkInk, heroAdvocate, bannerGavel, bannerConsult, bannerTraffic, catChallan, clientAnanya, clientGurpreet, advRohan }

/** 3D icon per service key (incl. 'challan'), and the soft tile tint behind it (as in the app's art.tsx). */
export const CAT_ICON = { criminal: catCriminal, civil: catCivil, matrimonial: catMatrimonial, accident: catAccident, consumer: catConsumer, notary: catNotary, other: catOther, challan: catChallan }
export const CAT_TINT = {
  criminal: ['#FBF3EC', '#F3E4D6'],
  civil: ['#F1F6FB', '#E1EBF5'],
  matrimonial: ['#FCF1F2', '#F5DFE2'],
  accident: ['#EFF5FC', '#DDE9F7'],
  consumer: ['#FDF6E7', '#F7E8C6'],
  notary: ['#FBF6EC', '#F1E6CF'],
  other: ['#FBF6E6', '#F2E6C2'],
  challan: ['#F2F4F8', '#E2E7F0'],
}

export const CATEGORIES = [
  { key: 'criminal', name: 'Criminal lawyer', short: 'Criminal', covers: 'Bail, FIR, cheque bounce, police complaints and trials', image: catCriminal, gstOnService: true, demoFee: 8000, demoScope: 'Bail application, one hearing, and advice on the next steps.', tone: { bg: '#F6E8E6', fg: '#8C2F2F' },
    long: 'Arrested or facing a police complaint? A verified criminal lawyer helps with bail, anticipatory bail, FIR quashing, cheque bounce (Section 138) cases and trial representation.', docs: ['FIR or complaint copy', 'Any notice received', 'ID proof'] },
  { key: 'civil', name: 'Civil lawyer', short: 'Civil & property', covers: 'Property, rent, recovery, contracts and injunctions', image: catCivil, gstOnService: true, demoFee: 6000, demoScope: 'Legal notice, reply review, and one consultation call in chat.', tone: { bg: '#E7EEF5', fg: '#2F5D8C' },
    long: 'Property disputes, rent and tenancy, money recovery, partition, contracts and injunctions. Get a legal notice drafted or your case filed by a verified civil lawyer.', docs: ['Agreement or sale deed', 'Correspondence with the other party', 'Payment proofs'] },
  { key: 'matrimonial', name: 'Matrimonial lawyer', short: 'Matrimonial', covers: 'Divorce, maintenance, child custody and domestic violence', image: catMatrimonial, gstOnService: true, demoFee: 5000, demoScope: 'Drafting and filing the joint petition, 2 court appearances, and an application to waive the cooling period.', tone: { bg: '#F4E8F0', fg: '#8C3F72' },
    long: 'Mutual consent or contested divorce, maintenance, child custody, domestic violence and dowry matters, handled privately by a verified family lawyer.', docs: ['Marriage certificate', 'Address proof', 'Any court notice'] },
  { key: 'accident', name: 'Accident case', short: 'Accident claims', covers: 'MACT claims, insurance disputes and compensation', image: catAccident, gstOnService: true, demoFee: 4000, demoScope: 'Filing the MACT claim petition with the documents you shared.', tone: { bg: '#FBEEE2', fg: '#B54708' },
    long: 'Road accident compensation (MACT), insurance claim disputes and settlement. A verified lawyer files and follows up your claim.', docs: ['FIR', 'Medical bills and reports', 'Insurance policy'] },
  { key: 'consumer', name: 'Consumer court', short: 'Consumer court', covers: 'Defective products, builder delays, refunds and services', image: catConsumer, gstOnService: true, demoFee: 3500, demoScope: 'Consumer complaint drafting and filing before the District Commission.', tone: { bg: '#E6F2EC', fg: '#2F7A5D' },
    long: 'Defective products, deficient services, builder delays, insurance and bank complaints. File before the District Consumer Commission with a verified lawyer.', docs: ['Invoice or agreement', 'Messages and emails with the seller', 'Photos of the defect'] },
  { key: 'notary', name: 'Notary services', short: 'Notary', covers: 'Affidavits, agreements and attestation', image: catNotary, gstOnService: false, demoFee: 500, demoScope: 'Affidavit drafting and notarisation.', tone: { bg: '#ECE9F5', fg: '#5B4A8C' },
    long: 'Affidavits, rent agreements, declarations and attestation, drafted and notarised quickly.', docs: ['Details to include', 'ID proof'] },
  { key: 'other', name: 'Other legal services', short: 'Other services', covers: 'Not sure which one? Describe it and our team will route it', image: catOther, gstOnService: true, demoFee: 2000, demoScope: 'Consultation and a written opinion on your matter.', tone: { bg: '#EFEDE8', fg: '#4A4740' },
    long: 'Not sure which kind of lawyer you need? Describe your problem and our team will route it to the right verified advocate.', docs: ['Anything related to your matter'] },
]
export const categoryOf = (k) => CATEGORIES.find((c) => c.key === k) ?? CATEGORIES[6]

export const PHOTOS = { priya: advPriya, rohan: advRohan, imran: advImran, harpreet: advHarpreet, ananya: clientAnanya, gurpreet: clientGurpreet }

/** A picker's options, always including the value already saved. */
export const withValue = (list, v) => (!v || list.includes(v) ? list : [v, ...list])

/** Only used until GET /api/meta has loaded: the admin edits the real lists in Settings. */
const LAUNCH_STATES = ['Madhya Pradesh', 'Maharashtra', 'Delhi', 'Rajasthan', 'Uttar Pradesh', 'Gujarat', 'West Bengal', 'Karnataka', 'Telangana', 'Tamil Nadu']
const LAUNCH_DISTRICTS = ['Indore', 'Bhopal', 'Ujjain', 'Gwalior', 'Jabalpur', 'Dewas', 'Sagar', 'Ratlam', 'Mumbai', 'Pune', 'Delhi', 'Jaipur', 'Lucknow', 'Ahmedabad', 'Kolkata', 'Bengaluru', 'Hyderabad', 'Chennai']

export const STATE_DISTRICTS = {
  'Madhya Pradesh': [
    'Indore', 'Bhopal', 'Ujjain', 'Gwalior', 'Jabalpur', 'Dewas', 'Sagar', 'Ratlam',
    'Rewa', 'Satna', 'Agar Malwa', 'Alirajpur', 'Anuppur', 'Ashoknagar', 'Balaghat',
    'Barwani', 'Betul', 'Bhind', 'Burhanpur', 'Chhatarpur', 'Chhindwara', 'Damoh',
    'Datia', 'Dhar', 'Dindori', 'Guna', 'Harda', 'Jhabua', 'Katni', 'Khandwa',
    'Khargone', 'Maihar', 'Mandla', 'Mandsaur', 'Mauganj', 'Morena', 'Narmadapuram',
    'Narsinghpur', 'Neemuch', 'Niwari', 'Pandhurna', 'Panna', 'Pithampur', 'Raisen',
    'Rajgarh', 'Sehore', 'Seoni', 'Shahdol', 'Shajapur', 'Sheopur', 'Shivpuri',
    'Sidhi', 'Singrauli', 'Tikamgarh', 'Umaria', 'Vidisha',
  ],
  Maharashtra: [
    'Mumbai', 'Pune', 'Nagpur', 'Nashik', 'Thane', 'Navi Mumbai', 'Aurangabad',
    'Chhatrapati Sambhajinagar', 'Solapur', 'Kolhapur', 'Ahilyanagar', 'Akola',
    'Amravati', 'Beed', 'Bhandara', 'Buldhana', 'Chandrapur', 'Dhule', 'Gadchiroli',
    'Gondia', 'Hingoli', 'Jalgaon', 'Jalna', 'Kalyan', 'Latur', 'Mumbai Suburban',
    'Nanded', 'Nandurbar', 'Osmanabad', 'Palghar', 'Parbhani', 'Raigad', 'Ratnagiri',
    'Sangli', 'Satara', 'Sindhudurg', 'Vasai-Virar', 'Wardha', 'Washim', 'Yavatmal',
  ],
  Delhi: [
    'Delhi', 'New Delhi', 'Central Delhi', 'East Delhi', 'North Delhi',
    'North East Delhi', 'North West Delhi', 'Shahdara', 'South Delhi',
    'South East Delhi', 'South West Delhi', 'West Delhi',
  ],
  Rajasthan: [
    'Jaipur', 'Jodhpur', 'Udaipur', 'Kota', 'Ajmer', 'Bikaner', 'Alwar',
    'Anupgarh', 'Balotra', 'Banswara', 'Baran', 'Barmer', 'Beawar', 'Bharatpur',
    'Bhilwara', 'Bundi', 'Chittorgarh', 'Churu', 'Dausa', 'Deeg', 'Dholpur',
    'Didwana-Kuchaman', 'Dudu', 'Dungarpur', 'Gangapur City', 'Hanumangarh',
    'Jaisalmer', 'Jalore', 'Jhalawar', 'Jhunjhunu', 'Karauli', 'Kekri',
    'Khairthal-Tijara', 'Kotputli-Behror', 'Nagaur', 'Neem Ka Thana', 'Pali',
    'Phalodi', 'Pratapgarh (RJ)', 'Rajsamand', 'Salumbar', 'Sanchore',
    'Sawai Madhopur', 'Shahpura (RJ)', 'Sikar', 'Sirohi', 'Sri Ganganagar', 'Tonk',
  ],
  'Uttar Pradesh': [
    'Lucknow', 'Noida', 'Ghaziabad', 'Kanpur', 'Agra', 'Varanasi', 'Prayagraj',
    'Meerut', 'Aligarh', 'Ambedkar Nagar', 'Amethi', 'Amroha', 'Auraiya', 'Ayodhya',
    'Azamgarh', 'Baghpat', 'Bahraich', 'Ballia', 'Balrampur (UP)', 'Banda (UP)',
    'Barabanki', 'Bareilly', 'Basti', 'Bhadohi', 'Bijnor', 'Budaun', 'Bulandshahr',
    'Chandauli', 'Chitrakoot', 'Deoria', 'Etah', 'Etawah', 'Farrukhabad', 'Fatehpur',
    'Firozabad', 'Gautam Buddha Nagar', 'Ghazipur', 'Gonda', 'Gorakhpur', 'Hamirpur',
    'Hapur', 'Hardoi', 'Hathras', 'Jalaun', 'Jaunpur', 'Jhansi', 'Kannauj',
    'Kanpur Dehat', 'Kasganj', 'Kaushambi', 'Kushinagar', 'Lakhimpur Kheri',
    'Lalitpur', 'Maharajganj', 'Mahoba', 'Mainpuri', 'Mathura', 'Mau', 'Mirzapur',
    'Moradabad', 'Muzaffarnagar', 'Pilibhit', 'Pratapgarh', 'Raebareli', 'Rampur',
    'Saharanpur', 'Sambhal', 'Sant Kabir Nagar', 'Shahjahanpur', 'Shamli', 'Shravasti',
    'Siddharthnagar', 'Sitapur', 'Sonbhadra', 'Sultanpur', 'Unnao',
  ],
  Gujarat: [
    'Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Gandhinagar', 'Bhavnagar',
    'Jamnagar', 'Amreli', 'Anand', 'Aravalli', 'Banaskantha', 'Bharuch', 'Botad',
    'Chhota Udaipur', 'Dahod', 'Dang', 'Devbhoomi Dwarka', 'Gir Somnath', 'Junagadh',
    'Kheda', 'Kutch', 'Mahisagar', 'Mehsana', 'Morbi', 'Narmada', 'Navsari',
    'Panchmahal', 'Patan', 'Porbandar', 'Sabarkantha', 'Surendranagar', 'Tapi',
    'Valsad', 'Vapi',
  ],
  'West Bengal': [
    'Kolkata', 'Howrah', 'Siliguri', 'Durgapur', 'Asansol', 'Darjeeling',
    'Alipurduar', 'Bankura', 'Birbhum', 'Cooch Behar', 'Dakshin Dinajpur',
    'Hooghly', 'Jalpaiguri', 'Jhargram', 'Kalimpong', 'Malda', 'Murshidabad',
    'Nadia', 'North 24 Parganas', 'Paschim Bardhaman', 'Paschim Medinipur',
    'Purba Bardhaman', 'Purba Medinipur', 'Purulia', 'South 24 Parganas',
    'Uttar Dinajpur',
  ],
  Karnataka: [
    'Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi', 'Belagavi', 'Kalaburagi',
    'Bagalkot', 'Ballari', 'Bengaluru Rural', 'Bidar', 'Chamarajanagar',
    'Chikkaballapura', 'Chikkamagaluru', 'Chitradurga', 'Dakshina Kannada',
    'Davanagere', 'Dharwad', 'Gadag', 'Hassan', 'Haveri', 'Kodagu', 'Kolar',
    'Koppal', 'Mandya', 'Raichur', 'Ramanagara', 'Shivamogga', 'Tumakuru',
    'Udupi', 'Uttara Kannada', 'Vijayanagara', 'Vijayapura', 'Yadgir',
  ],
  Telangana: [
    'Hyderabad', 'Warangal', 'Nizamabad', 'Karimnagar', 'Khammam', 'Adilabad',
    'Bhadradri Kothagudem', 'Hanumakonda', 'Jagtial', 'Jangaon',
    'Jayashankar Bhupalpally', 'Jogulamba Gadwal', 'Kamareddy', 'Komaram Bheem',
    'Mahabubabad', 'Mahabubnagar', 'Mancherial', 'Medak', 'Medchal-Malkajgiri',
    'Mulugu', 'Nagarkurnool', 'Nalgonda', 'Narayanpet', 'Nirmal', 'Peddapalli',
    'Rajanna Sircilla', 'Rangareddy', 'Sangareddy', 'Siddipet', 'Suryapet',
    'Vikarabad', 'Wanaparthy', 'Yadadri Bhuvanagiri',
  ],
  'Tamil Nadu': [
    'Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli',
    'Ariyalur', 'Chengalpattu', 'Cuddalore', 'Dharmapuri', 'Dindigul', 'Erode',
    'Kallakurichi', 'Kanchipuram', 'Kanyakumari', 'Karur', 'Krishnagiri',
    'Mayiladuthurai', 'Nagapattinam', 'Namakkal', 'Nilgiris', 'Perambalur',
    'Pudukkottai', 'Ramanathapuram', 'Ranipet', 'Sivaganga', 'Tenkasi',
    'Thanjavur', 'Theni', 'Thoothukudi', 'Tirupathur', 'Tiruppur', 'Tiruvallur',
    'Tiruvannamalai', 'Tiruvarur', 'Vellore', 'Viluppuram', 'Virudhunagar',
  ],
  'Andaman and Nicobar Islands': ['Port Blair', 'Nicobar', 'North and Middle Andaman', 'South Andaman'],
  'Andhra Pradesh': [
    'Visakhapatnam', 'Vijayawada', 'Guntur', 'Tirupati', 'Kurnool', 'Rajahmundry',
    'Alluri Sitharama Raju', 'Anakapalli', 'Ananthapuramu', 'Annamayya', 'Bapatla',
    'Chittoor', 'Dr. B.R. Ambedkar Konaseema', 'East Godavari', 'Eluru', 'Kakinada',
    'Krishna', 'Nandyal', 'NTR', 'Palnadu', 'Parvathipuram Manyam', 'Prakasam',
    'Sri Potti Sriramulu Nellore', 'Sri Sathya Sai', 'Srikakulam', 'Vizianagaram',
    'West Godavari', 'YSR Kadapa',
  ],
  'Arunachal Pradesh': [
    'Itanagar', 'Anjaw', 'Changlang', 'Dibang Valley', 'East Kameng', 'East Siang',
    'Kamle', 'Kra Daadi', 'Kurung Kumey', 'Lepa Rada', 'Lohit', 'Longding',
    'Lower Dibang Valley', 'Lower Siang', 'Lower Subansiri', 'Namsai',
    'Pakke Kessang', 'Papum Pare', 'Shi Yomi', 'Siang', 'Tawang', 'Tirap',
    'Upper Siang', 'Upper Subansiri', 'West Kameng', 'West Siang',
  ],
  Assam: [
    'Guwahati', 'Dibrugarh', 'Silchar', 'Jorhat', 'Tezpur', 'Baksa', 'Barpeta',
    'Biswanath', 'Bongaigaon', 'Cachar', 'Charaideo', 'Chirang', 'Darrang',
    'Dhemaji', 'Dhubri', 'Dima Hasao', 'Goalpara', 'Golaghat', 'Hailakandi',
    'Hojai', 'Kamrup', 'Kamrup Metropolitan', 'Karbi Anglong', 'Karimganj',
    'Kokrajhar', 'Lakhimpur', 'Majuli', 'Morigaon', 'Nagaon', 'Nalbari',
    'Sivasagar', 'Sonitpur', 'South Salmara-Mankachar', 'Tamulpur', 'Tinsukia',
    'Udalguri', 'West Karbi Anglong',
  ],
  Bihar: [
    'Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur', 'Purnia', 'Araria', 'Arwal',
    'Aurangabad (Bihar)', 'Banka', 'Begusarai', 'Bhojpur', 'Buxar', 'Darbhanga',
    'East Champaran', 'Gopalganj', 'Jamui', 'Jehanabad', 'Kaimur', 'Katihar',
    'Khagaria', 'Kishanganj', 'Lakhisarai', 'Madhepura', 'Madhubani', 'Munger',
    'Nalanda', 'Nawada', 'Rohtas', 'Saharsa', 'Samastipur', 'Saran', 'Sheikhpura',
    'Sheohar', 'Sitamarhi', 'Siwan', 'Supaul', 'Vaishali', 'West Champaran',
  ],
  Chandigarh: ['Chandigarh'],
  Chhattisgarh: [
    'Raipur', 'Bilaspur', 'Durg', 'Bhilai', 'Korba', 'Balod', 'Baloda Bazar',
    'Balrampur', 'Bastar', 'Bemetara', 'Bijapur', 'Dantewada', 'Dhamtari',
    'Gariaband', 'Gaurela-Pendra-Marwahi', 'Janjgir-Champa', 'Jashpur', 'Kabirdham',
    'Kanker', 'Khairagarh-Chhuikhadan-Gandai', 'Kondagaon', 'Koriya', 'Mahasamund',
    'Manendragarh-Chirmiri-Bharatpur', 'Mohla-Manpur-Ambagarh Chowki', 'Mungeli',
    'Narayanpur', 'Raigarh', 'Rajnandgaon', 'Sakti', 'Sarangarh-Bilaigarh',
    'Sukma', 'Surajpur', 'Surguja',
  ],
  'Dadra and Nagar Haveli and Daman and Diu': ['Silvassa', 'Daman', 'Diu', 'Dadra and Nagar Haveli'],
  Goa: ['North Goa', 'South Goa', 'Panaji', 'Margao', 'Vasco da Gama', 'Mapusa', 'Ponda'],
  Haryana: [
    'Gurugram', 'Faridabad', 'Panipat', 'Ambala', 'Karnal', 'Hisar', 'Bhiwani',
    'Charkhi Dadri', 'Fatehabad', 'Jhajjar', 'Jind', 'Kaithal', 'Kurukshetra',
    'Mahendragarh', 'Nuh', 'Palwal', 'Panchkula', 'Rewari', 'Rohtak', 'Sirsa',
    'Sonipat', 'Yamunanagar',
  ],
  'Himachal Pradesh': [
    'Shimla', 'Dharamshala', 'Mandi', 'Solan', 'Kullu', 'Bilaspur (HP)',
    'Chamba', 'Hamirpur (HP)', 'Kangra', 'Kinnaur', 'Lahaul and Spiti',
    'Sirmaur', 'Una',
  ],
  'Jammu and Kashmir': [
    'Srinagar', 'Jammu', 'Anantnag', 'Bandipora', 'Baramulla', 'Budgam', 'Doda',
    'Ganderbal', 'Kathua', 'Kishtwar', 'Kulgam', 'Kupwara', 'Poonch', 'Pulwama',
    'Rajouri', 'Ramban', 'Reasi', 'Samba', 'Shopian', 'Udhampur',
  ],
  Jharkhand: [
    'Ranchi', 'Jamshedpur', 'Dhanbad', 'Bokaro', 'Hazaribagh', 'Chatra',
    'Deoghar', 'Dumka', 'East Singhbhum', 'Garhwa', 'Giridih', 'Godda', 'Gumla',
    'Jamtara', 'Khunti', 'Koderma', 'Latehar', 'Lohardaga', 'Pakur', 'Palamu',
    'Ramgarh', 'Sahibganj', 'Seraikela Kharsawan', 'Simdega', 'West Singhbhum',
  ],
  Kerala: [
    'Kochi', 'Thiruvananthapuram', 'Kozhikode', 'Thrissur', 'Kollam', 'Alappuzha',
    'Ernakulam', 'Idukki', 'Kannur', 'Kasaragod', 'Kottayam', 'Malappuram',
    'Palakkad', 'Pathanamthitta', 'Wayanad',
  ],
  Ladakh: ['Leh', 'Kargil'],
  Lakshadweep: ['Kavaratti', 'Agatti', 'Minicoy'],
  Manipur: [
    'Imphal West', 'Imphal East', 'Bishnupur', 'Chandel', 'Churachandpur',
    'Jiribam', 'Kakching', 'Kamjong', 'Kangpokpi', 'Noney', 'Pherzawl', 'Senapati',
    'Tamenglong', 'Tengnoupal', 'Thoubal', 'Ukhrul',
  ],
  Meghalaya: [
    'Shillong', 'East Garo Hills', 'East Jaintia Hills', 'East Khasi Hills',
    'Eastern West Khasi Hills', 'North Garo Hills', 'Ri Bhoi', 'South Garo Hills',
    'South West Garo Hills', 'South West Khasi Hills', 'West Garo Hills',
    'West Jaintia Hills', 'West Khasi Hills',
  ],
  Mizoram: [
    'Aizawl', 'Champhai', 'Hnahthial', 'Khawzawl', 'Kolasib', 'Lawngtlai',
    'Lunglei', 'Mamit', 'Saiha', 'Saitual', 'Serchhip',
  ],
  Nagaland: [
    'Kohima', 'Dimapur', 'Chumoukedima', 'Kiphire', 'Longleng', 'Mokokchung',
    'Mon', 'Niuland', 'Noklak', 'Peren', 'Phek', 'Shamator', 'Tseminyu',
    'Tuensang', 'Wokha', 'Zunheboto',
  ],
  Odisha: [
    'Bhubaneswar', 'Cuttack', 'Rourkela', 'Puri', 'Sambalpur', 'Angul', 'Balangir',
    'Balasore', 'Bargarh', 'Bhadrak', 'Boudh', 'Deogarh', 'Dhenkanal', 'Gajapati',
    'Ganjam', 'Jagatsinghpur', 'Jajpur', 'Jharsuguda', 'Kalahandi', 'Kandhamal',
    'Kendrapara', 'Kendujhar', 'Khordha', 'Koraput', 'Malkangiri', 'Mayurbhanj',
    'Nabarangpur', 'Nayagarh', 'Nuapada', 'Rayagada', 'Subarnapur', 'Sundargarh',
  ],
  Puducherry: ['Puducherry', 'Karaikal', 'Mahe', 'Yanam'],
  Punjab: [
    'Chandigarh', 'Ludhiana', 'Amritsar', 'Jalandhar', 'Patiala', 'Mohali', 'Bathinda',
    'Barnala', 'Faridkot', 'Fatehgarh Sahib', 'Fazilka', 'Ferozepur',
    'Gurdaspur', 'Hoshiarpur', 'Kapurthala', 'Malerkotla', 'Mansa', 'Moga',
    'Pathankot', 'Rupnagar', 'Sangrur', 'Shaheed Bhagat Singh Nagar',
    'Sri Muktsar Sahib', 'Tarn Taran',
  ],
  Sikkim: ['Gangtok', 'Gyalshing', 'Mangan', 'Namchi', 'Pakyong', 'Soreng'],
  Tripura: [
    'Agartala', 'Dhalai', 'Gomati', 'Khowai', 'North Tripura', 'Sepahijala',
    'South Tripura', 'Unakoti', 'West Tripura',
  ],
  Uttarakhand: [
    'Dehradun', 'Haridwar', 'Nainital', 'Rishikesh', 'Haldwani', 'Roorkee',
    'Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Pauri Garhwal', 'Pithoragarh',
    'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi',
  ],
}

const sortAlpha = (list) => [...list].sort((a, b) => a.localeCompare(b))

export const STATES = sortAlpha(new Set([...LAUNCH_STATES, ...Object.keys(STATE_DISTRICTS)]))
export const DISTRICTS = sortAlpha(new Set([...LAUNCH_DISTRICTS, ...Object.values(STATE_DISTRICTS).flat()]))

const ALL_MAPPED_DISTRICTS = new Set(Object.values(STATE_DISTRICTS).flat())
const unique = (list) => [...new Set(list.filter(Boolean))]

/** All known districts (admin settings + per-state defaults), deduplicated and sorted alphabetically. */
export const allDistricts = (metaDistricts) => sortAlpha(unique([...(metaDistricts?.length ? metaDistricts : DISTRICTS), ...Object.values(STATE_DISTRICTS).flat()]))

/** Districts/cities belonging to the selected state, sorted alphabetically. */
export function districtsForState(state, metaDistricts, currentValue) {
  const mapped = STATE_DISTRICTS[state]
  const base = metaDistricts?.length ? metaDistricts : DISTRICTS
  if (!mapped) return sortAlpha(withValue(base, currentValue))
  const fromMeta = base.filter((d) => mapped.includes(d))
  const list = sortAlpha(unique([...fromMeta, ...mapped]))
  if (currentValue && !list.includes(currentValue) && !ALL_MAPPED_DISTRICTS.has(currentValue)) {
    return sortAlpha([currentValue, ...list])
  }
  return list
}

/** Ensures the selected district belongs to `state` (falling back to its first district). */
export function resolveDistrictForState(state, currentDistrict, metaDistricts) {
  const list = districtsForState(state, metaDistricts, currentDistrict)
  return list.includes(currentDistrict) ? currentDistrict : (list[0] ?? '')
}
export const REQ_LANGS = ['Hindi', 'English', 'Marathi', 'Gujarati', 'Bengali', 'Punjabi', 'Tamil', 'Telugu', 'Kannada']

export const DOC_STEPS = [
  { key: 'districtBar', title: 'District Bar Association card', hint: 'Your District Bar Association membership card. Both sides if it has text on the back.' },
  { key: 'stateBar', title: 'State Bar Council certificate', hint: 'The certificate issued by your State Bar Council.' },
  { key: 'enrolment', title: 'Enrolment certificate', hint: 'Your enrolment certificate or a clear copy of it.' },
  { key: 'cop', title: 'Certificate of Practice (COP)', hint: 'Your Bar Council Certificate of Practice (COP) or a clear copy of it.' },
  { key: 'aadhaarFront', title: 'Aadhaar (front)', hint: 'Only our verification team can see it.' },
  { key: 'aadhaarBack', title: 'Aadhaar (back)', hint: 'With the address readable.' },
]

export const CHALLANS = [
  { id: 'MP4521100923', vehicle: 'MP 09 AB 1234', offence: 'Over-speeding', amount: 1000, place: 'AB Road, Vijay Nagar, Indore', date: '02 Nov 2026', due: 'Due in 18 days' },
  { id: 'MP4521100511', vehicle: 'MP 09 AB 1234', offence: 'Parking in no-parking zone', amount: 500, place: 'Rajwada, Indore', date: '27 Oct 2026', due: 'Due in 12 days' },
  { id: 'MP4521099874', vehicle: 'MP 09 AB 1234', offence: 'Driving without seat belt', amount: 1000, place: 'Bhawarkua Square, Indore', date: '14 Oct 2026', due: 'Overdue, may go to court', overdue: true },
  { id: 'MP4521101207', vehicle: 'MP 09 ZX 4410', offence: 'Riding without helmet', amount: 500, place: 'Palasia Square, Indore', date: '09 Nov 2026', due: 'Due in 25 days' },
]

export const FAQS = [
  { q: 'Will the advocate see my phone number?', a: "No. You and your advocate talk through private chat. Neither side's phone number is shared." },
  { q: 'When does the advocate get paid?', a: "Your payment is held by Vakeel Bhai. It is released after you confirm the work is done, or automatically after a few days if you don't raise a dispute." },
  { q: 'How are advocates verified?', a: "Our team checks each advocate's District Bar Association card, State Bar Council certificate, enrolment certificate and Aadhaar before their profile goes live." },
  { q: 'Can I get a refund?', a: 'If the work is not done, raise a dispute from the request before confirming. Our team reviews it and can refund you.' },
  { q: 'How does the commission work for advocates?', a: 'Vakeel Bhai keeps a commission (20% at launch, set by the admin) plus GST on that commission. The rest goes to your wallet when the client confirms.' },
  { q: 'Is Vakeel Bhai a law firm?', a: 'No. Vakeel Bhai is a technology platform that connects you with independent, verified advocates.' },
]

export const DECLINE_REASONS = ['Not my practice area', 'Too many active cases', 'Conflict of interest', 'Not available this week']
export const DISPUTE_REASONS = ['Work not done as agreed', 'Advocate stopped responding', 'Charged more than the quote', 'Other']
export const GST_RETURNS = ['GSTR-1', 'GSTR-3B', 'GSTR-9 (annual)', 'New GST registration']
export const GST_STATUSES = ['Requested', 'In review', 'Documents needed', 'Filed', 'Closed']

export const PLAY_STORE_URL = import.meta.env.VITE_PLAY_STORE_URL || ''
