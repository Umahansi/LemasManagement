import {useEffect, useState} from 'react';
import { getProperties } from '../services/propertyService';
import PropertyCard from '../components/propertyCard';

type Property = {
    _id : string
    title: string
    location: string
    description:string
    rating:number
    type: string
    price: number
    units: number
    status: string
    images: string[]
}

function PropertyPage() {
    const[properties,setProperties] = useState<Property[]>([]);

    useEffect(()=> {
        getProperties().then(data => setProperties(data))

    },[])

    return(
        <div className="bg-white text-black p-4">
            <h1>Properties</h1>
            <div className="flex flex-row items-center gap-6">
                {properties.map((property) => (
                    <PropertyCard
                        key={property._id}
                        property={property}
                    />
                ))}
            </div>
        </div>
    )

}
export default PropertyPage;